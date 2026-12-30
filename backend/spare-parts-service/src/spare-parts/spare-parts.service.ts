import { HttpService } from "@nestjs/axios";
import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { RpcException } from "@nestjs/microservices";
import { firstValueFrom } from "rxjs";

const SPAREPART_INDEX = "app_prod_data_subdomain_sparepart";
const DEVICE_INDEX = "app_prod_data_subdomain_device";
const REPAIRER_INDEX = "app_prod_data_subdomain_repairer";

/** Case and punctuation differ between the two catalogues; the appliance does not. */
const squash = (value: unknown): string =>
  String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");

/**
 * The words that tell a model from another. "+" is one of them: "Galaxy S24+" is
 * another phone than "Galaxy S24". A network or a note in brackets is not.
 */
const modelWords = (name: unknown): string[] =>
  String(name ?? "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/\+/g, " plus ")
    .split(/[^a-z0-9]+/)
    .filter((word) => word && !["4g", "5g", "lte"].includes(word));

/** Spaces and dashes differ between the two catalogues: "WM-16 W890" is "WM16W890". */
const sameModel = (a: string[], b: string[]): boolean =>
  a.join("") === b.join("");

/** "Serie 4 WAN28290" is "WAN28290" with its range in front. */
const endsWithModel = (long: string[], short: string[]): boolean =>
  long.some((_, i) => sameModel(long.slice(i), short));

/** A device model as the catalogue names it, and the device on offer it was read from. */
interface ModelCandidate {
  slug: string;
  brand: string;
  name: string[];
  deviceId?: string;
}

const candidate = (model: any, deviceId?: string): ModelCandidate => ({
  slug: String(model?.slug ?? ""),
  brand: squash(model?.brand?.name),
  name: modelWords(model?.name),
  deviceId,
});

/**
 * Meilisearch ranks by relevance and never refuses: a known brand always brings
 * back that brand's other appliances. The hits have to be checked, not trusted.
 *
 * When no name is the same, one that only adds or drops a range in front is
 * accepted, and only the best ranked. More words behind make another model:
 * "Galaxy S24 Ultra", "Latitude 5420 Rugged".
 */
const matching = (
  candidates: ModelCandidate[],
  brand: string,
  model: string,
): ModelCandidate[] => {
  const wantBrand = squash(brand);
  const wantModel = modelWords(model);
  if (!wantBrand || wantModel.length === 0) {
    return [];
  }

  const ofBrand = candidates.filter(
    (c) => c.slug && c.name.length > 0 && c.brand === wantBrand,
  );
  const same = ofBrand.filter((c) => sameModel(c.name, wantModel));
  if (same.length > 0) {
    return same;
  }

  const close = ofBrand.find(
    (c) => endsWithModel(c.name, wantModel) || endsWithModel(wantModel, c.name),
  );

  return close ? ofBrand.filter((c) => c.slug === close.slug) : [];
};

/** `field IN ["a", "b"]`, each value once. */
const isOneOf = (field: string, values: string[]): string =>
  `${field} IN [${[...new Set(values)].map((v) => JSON.stringify(v)).join(", ")}]`;

@Injectable()
export class SparePartsAdapterService {
  private readonly logger = new Logger(SparePartsAdapterService.name);
  private readonly baseUrl: string;
  private readonly token: string;

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {
    this.baseUrl = this.configService.get<string>(
      "MEILISEARCH_URL",
      "https://search.spc-e6.cris-tech.io",
    );
    this.token = this.configService.get<string>("MEILISEARCH_SEARCH_TOKEN", "");
  }

  private headers() {
    return {
      Authorization: `Bearer ${this.token}`,
      "Content-Type": "application/json",
    };
  }

  async search(data: {
    q?: string;
    brand?: string;
    category?: string;
    offset?: number;
    limit?: number;
  }): Promise<any> {
    try {
      const { q = "", brand, category, offset = 0, limit = 20 } = data;

      // Append brand/category to the query string — Meilisearch full-text search
      // handles them without requiring filterable attributes to be pre-configured.
      const terms = [q, brand, category].filter(Boolean).join(" ");

      const body: Record<string, any> = {
        q: terms,
        offset,
        limit,
      };

      const url = `${this.baseUrl}/indexes/${SPAREPART_INDEX}/search`;
      const response = await firstValueFrom(
        this.httpService.post<any>(url, body, { headers: this.headers() }),
      );
      return response.data;
    } catch (error: any) {
      this.logger.error(`Meilisearch search error: ${error?.message}`);
      return { hits: [], estimatedTotalHits: 0, offset: 0, limit: 20 };
    }
  }
  /** One part. Its document is written for Service Hub: it holds all that the page shows. */
  async getById(data: { id: string }): Promise<any> {
    try {
      const url = `${this.baseUrl}/indexes/${SPAREPART_INDEX}/documents/${encodeURIComponent(data.id)}`;
      const response = await firstValueFrom(
        this.httpService.get<any>(url, { headers: this.headers() }),
      );
      return response.data;
    } catch (error: any) {
      // The code, not the 404 alone: a missing index answers 404 too.
      const code = error?.response?.data?.code;
      if (code === "document_not_found") {
        return null;
      }

      this.logger.error(
        `Meilisearch getById error: ${error?.message}${code ? ` (${code})` : ""}`,
      );
      // An index out of reach says nothing about the part: null would be
      // answered "not found".
      throw new RpcException({
        message: "Spare parts catalogue unreachable",
        status: 503,
      });
    }
  }
  async list(data: { offset?: number; limit?: number }): Promise<any> {
    return this.search({ q: "", offset: data.offset, limit: data.limit });
  }

  async searchByDevice(data: {
    brand: string;
    model: string;
    offset?: number;
    limit?: number;
  }): Promise<any> {
    const { brand, model, offset = 0, limit = 20 } = data;
    try {
      // Read from both sides: a model can have parts that fit it and no device
      // on offer, or a device on offer whose parts were not declared to fit it.
      const q = `${brand} ${model}`;
      const found = await firstValueFrom(
        this.httpService.post<any>(
          `${this.baseUrl}/multi-search`,
          {
            queries: [
              {
                indexUid: DEVICE_INDEX,
                q,
                limit: 20,
                attributesToRetrieve: ["objectID", "model"],
              },
              {
                indexUid: SPAREPART_INDEX,
                q,
                limit: 20,
                attributesToRetrieve: ["compatibleDeviceModels"],
                // Or twenty parts of one phone leave no room for the next.
                distinct: "compatibleDeviceModels.slug",
              },
            ],
          },
          { headers: this.headers() },
        ),
      );
      const [devices, parts] = (found.data?.results ?? []).map(
        (result: any) => result?.hits ?? [],
      );
      const models = matching(
        [
          ...(devices ?? []).map((d: any) => candidate(d.model, d.objectID)),
          ...(parts ?? []).flatMap((p: any) =>
            (p.compatibleDeviceModels ?? []).map((m: any) => candidate(m)),
          ),
        ],
        brand,
        model,
      );

      if (models.length === 0) {
        // No brand-only fallback here on purpose: it is what put a television
        // board on a phone page.
        this.logger.warn(
          `searchByDevice: no device model matching "${q}", returning nothing`,
        );
        return { hits: [], estimatedTotalHits: 0, offset, limit };
      }

      const filters = [
        isOneOf(
          "compatibleDeviceModels.slug",
          models.map((m) => m.slug),
        ),
      ];
      const deviceIds = models.flatMap((m) => m.deviceId ?? []);
      if (deviceIds.length > 0) {
        filters.push(isOneOf("device.id", deviceIds));
      }

      // Both fields must be filterable in the catalogue's index: Meilisearch
      // rejects the request otherwise, which the catch below turns into an
      // empty list.
      const response = await firstValueFrom(
        this.httpService.post<any>(
          `${this.baseUrl}/indexes/${SPAREPART_INDEX}/search`,
          { q: "", filter: filters.join(" OR "), offset, limit },
          { headers: this.headers() },
        ),
      );

      return response.data;
    } catch (error: any) {
      // Meilisearch explains a rejected filter in the response body; the axios
      // message alone is just the status code, which is what made the previous
      // failure so hard to see.
      this.logger.error(
        `Meilisearch searchByDevice error: ${error?.message}` +
          (error?.response?.data
            ? ` — ${JSON.stringify(error.response.data)}`
            : ''),
      );
      return { hits: [], estimatedTotalHits: 0, offset, limit };
    }
  }

  async multiSearch(data: { q: string }): Promise<any> {
    try {
      const { q } = data;
      const url = `${this.baseUrl}/multi-search`;
      const body = {
        queries: [
          { indexUid: SPAREPART_INDEX, q, limit: 5 },
          { indexUid: DEVICE_INDEX, q, limit: 5 },
          { indexUid: REPAIRER_INDEX, q, limit: 5 },
        ],
      };
      const response = await firstValueFrom(
        this.httpService.post<any>(url, body, { headers: this.headers() }),
      );
      return response.data;
    } catch (error: any) {
      this.logger.error(`Meilisearch multi-search error: ${error?.message}`);
      return { results: [] };
    }
  }
}
