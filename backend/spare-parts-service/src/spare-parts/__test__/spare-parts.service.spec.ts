/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/unbound-method */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import { Test, TestingModule } from '@nestjs/testing';
import { SparePartsAdapterService } from '../spare-parts.service';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { RpcException } from '@nestjs/microservices';
import { of, throwError } from 'rxjs';
import { Logger } from '@nestjs/common';

const BASE_URL = 'https://search.spc-e6.cris-tech.io';
const SPAREPART_INDEX = 'app_prod_data_subdomain_sparepart';

describe('SparePartsAdapterService', () => {
  let service: SparePartsAdapterService;
  let httpService: HttpService;
  let errorSpy: jest.SpyInstance;

  beforeEach(async () => {
    errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SparePartsAdapterService,
        {
          provide: HttpService,
          useValue: { get: jest.fn(), post: jest.fn() },
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string, defaultValue?: string) => {
              if (key === 'MEILISEARCH_URL') return BASE_URL;
              if (key === 'MEILISEARCH_SEARCH_TOKEN') return 'test-token';
              return defaultValue;
            }),
          },
        },
      ],
    }).compile();

    service = module.get<SparePartsAdapterService>(SparePartsAdapterService);
    httpService = module.get<HttpService>(HttpService);
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // ---------------------------------------------------------------------------
  // search()
  // ---------------------------------------------------------------------------
  describe('search', () => {
    const mockSearchResult = {
      hits: [{ objectID: 'abc', model: { name: 'IronWolf' } }],
      estimatedTotalHits: 1,
      offset: 0,
      limit: 20,
    };

    it('should call the Meilisearch search endpoint with merged query terms', async () => {
      jest
        .spyOn(httpService, 'post')
        .mockReturnValue(of({ data: mockSearchResult } as any));

      const result = await service.search({
        q: 'IronWolf',
        brand: 'Seagate',
        offset: 0,
        limit: 20,
      });

      expect(httpService.post).toHaveBeenCalledWith(
        `${BASE_URL}/indexes/${SPAREPART_INDEX}/search`,
        expect.objectContaining({ q: 'IronWolf Seagate', offset: 0, limit: 20 }),
        expect.objectContaining({ headers: expect.any(Object) }),
      );
      expect(result).toEqual(mockSearchResult);
    });

    it('should merge brand and category into the query string', async () => {
      jest
        .spyOn(httpService, 'post')
        .mockReturnValue(of({ data: mockSearchResult } as any));

      await service.search({ q: 'disk', brand: 'Seagate', category: 'HDD' });

      expect(httpService.post).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ q: 'disk Seagate HDD' }),
        expect.any(Object),
      );
    });

    it('should use an empty string when no query terms are provided', async () => {
      jest
        .spyOn(httpService, 'post')
        .mockReturnValue(of({ data: mockSearchResult } as any));

      await service.search({});

      expect(httpService.post).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ q: '' }),
        expect.any(Object),
      );
    });

    it('should return a safe fallback and log error on HTTP failure', async () => {
      jest
        .spyOn(httpService, 'post')
        .mockReturnValue(throwError(() => new Error('Network error')));

      const result = await service.search({ q: 'test' });

      expect(result).toEqual({
        hits: [],
        estimatedTotalHits: 0,
        offset: 0,
        limit: 20,
      });
      expect(errorSpy).toHaveBeenCalled();
    });
  });

  // ---------------------------------------------------------------------------
  // getById()
  // ---------------------------------------------------------------------------
  describe('getById', () => {
    const id = '019d1fdf-24d2-75dc-aeba-d4eb25a61879';
    const refused = (status: number, code: string) =>
      throwError(() =>
        Object.assign(new Error(`Request failed with status code ${status}`), {
          response: { status, data: { code } },
        }),
      );

    it('should read the document of the part', async () => {
      const part = { objectID: id, model: { name: 'IronWolf 10 To' } };
      jest.spyOn(httpService, 'get').mockReturnValue(of({ data: part } as any));

      expect(await service.getById({ id })).toEqual(part);
      expect(httpService.get).toHaveBeenCalledWith(
        `${BASE_URL}/indexes/${SPAREPART_INDEX}/documents/${id}`,
        {
          headers: expect.objectContaining({
            Authorization: 'Bearer test-token',
          }),
        },
      );
    });

    it('should keep an id from reaching another address of the search engine', async () => {
      jest.spyOn(httpService, 'get').mockReturnValue(of({ data: {} } as any));

      await service.getById({ id: '../../keys?x=1' });

      expect(httpService.get).toHaveBeenCalledWith(
        `${BASE_URL}/indexes/${SPAREPART_INDEX}/documents/..%2F..%2Fkeys%3Fx%3D1`,
        expect.anything(),
      );
    });

    it('should answer null when no part has that id', async () => {
      jest
        .spyOn(httpService, 'get')
        .mockReturnValue(refused(404, 'document_not_found'));

      expect(await service.getById({ id })).toBeNull();
      expect(errorSpy).not.toHaveBeenCalled();
    });

    // A missing index answers 404 as a missing part does, and a key without
    // `documents.get` answers 403: neither says that the part does not exist.
    it.each([
      [404, 'index_not_found'],
      [403, 'invalid_api_key'],
    ])('should fail, not answer "not found", on %i %s', async (status, code) => {
      jest.spyOn(httpService, 'get').mockReturnValue(refused(status, code));

      await expect(service.getById({ id })).rejects.toBeInstanceOf(
        RpcException,
      );
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining(code));
    });

    it('should fail when the search engine does not answer', async () => {
      jest
        .spyOn(httpService, 'get')
        .mockReturnValue(throwError(() => new Error('ECONNREFUSED')));

      await expect(service.getById({ id })).rejects.toBeInstanceOf(
        RpcException,
      );
    });
  });

  // ---------------------------------------------------------------------------
  // list()
  // ---------------------------------------------------------------------------
  describe('list', () => {
    it('should delegate to search() with an empty query', async () => {
      const searchSpy = jest
        .spyOn(service, 'search')
        .mockResolvedValue({ hits: [], estimatedTotalHits: 0 });

      await service.list({ offset: 10, limit: 5 });

      expect(searchSpy).toHaveBeenCalledWith({ q: '', offset: 10, limit: 5 });
    });

    it('should use default offset and limit when not provided', async () => {
      const searchSpy = jest
        .spyOn(service, 'search')
        .mockResolvedValue({ hits: [], estimatedTotalHits: 0 });

      await service.list({});

      expect(searchSpy).toHaveBeenCalledWith({
        q: '',
        offset: undefined,
        limit: undefined,
      });
    });
  });

  // ---------------------------------------------------------------------------
  // searchByDevice()
  // ---------------------------------------------------------------------------
  describe('searchByDevice', () => {
    const nothing = { hits: [], estimatedTotalHits: 0, offset: 0, limit: 20 };
    const model = (slug: string, brand: string, name: string) => ({
      slug: `device-model-${slug}`,
      name,
      brand: { name: brand },
    });
    const S23 = model('s23', 'Samsung', 'Galaxy S23');

    /** What both indexes answer to the name, then the parts. */
    const answer = (devices: any[], fits: any[], parts: any[] = []) =>
      jest
        .spyOn(httpService, 'post')
        .mockReturnValueOnce(
          of({
            data: {
              results: [
                { hits: devices },
                { hits: fits.map((m) => ({ compatibleDeviceModels: [m] })) },
              ],
            },
          } as any),
        )
        .mockReturnValueOnce(
          of({
            data: { hits: parts, estimatedTotalHits: parts.length },
          } as any),
        );

    const expectFilter = (filter: string) =>
      expect(httpService.post).toHaveBeenLastCalledWith(
        `${BASE_URL}/indexes/${SPAREPART_INDEX}/search`,
        { q: '', filter, offset: 0, limit: 20 },
        expect.anything(),
      );

    it('should list the parts that fit the model, with no such device on offer', async () => {
      answer([], [S23], [{ objectID: 'sp-1' }]);

      const result = await service.searchByDevice({
        brand: 'Samsung',
        model: 'Galaxy S23',
      });

      expect(result.hits).toHaveLength(1);
      expectFilter('compatibleDeviceModels.slug IN ["device-model-s23"]');
    });

    it('should add the parts taken from the devices of that model', async () => {
      answer(
        [
          { objectID: 'dev-1', model: S23 },
          { objectID: 'dev-2', model: S23 },
        ],
        [S23],
      );

      await service.searchByDevice({ brand: 'Samsung', model: 'Galaxy S23' });

      expectFilter(
        'compatibleDeviceModels.slug IN ["device-model-s23"] OR device.id IN ["dev-1", "dev-2"]',
      );
    });

    it('should skip a hit of the same brand but a different appliance', async () => {
      // The defect this guards: Meilisearch ranks by relevance and never
      // refuses, so "Samsung Galaxy S23" came back with a Samsung television
      // whose power board was then offered as a part for the phone.
      const tv = model('tv', 'Samsung', 'UE50TU7025');
      answer([{ objectID: 'dev-tv', model: tv }], [tv]);

      const result = await service.searchByDevice({
        brand: 'Samsung',
        model: 'Galaxy S23',
      });

      expect(result).toEqual(nothing);
      // No second call: nothing is fetched for a device we could not identify,
      // and in particular not the brand's other parts.
      expect(httpService.post).toHaveBeenCalledTimes(1);
    });

    it('should leave out a longer name when the same name exists', async () => {
      const ultra = model('s23-ultra', 'Samsung', 'Galaxy S23 Ultra');
      answer([{ objectID: 'dev-ultra', model: ultra }], [ultra, S23]);

      await service.searchByDevice({ brand: 'Samsung', model: 'Galaxy S23' });

      expectFilter('compatibleDeviceModels.slug IN ["device-model-s23"]');
    });

    it.each([
      ['Galaxy S23', 'Galaxy S23 5G'],
      ['Galaxy S23 (Online Exclusive)', 'Galaxy S23'],
      ['WAN28290', 'Serie 4 WAN28290'],
      ['Serie 4 WAN28290', 'WAN28290'],
      ['WM-16 W890', 'WM16W890'],
    ])('should take "%s" and "%s" for one model', async (wanted, listed) => {
      answer([], [model('listed', 'Any', listed)]);

      await service.searchByDevice({ brand: 'Any', model: wanted });

      expectFilter('compatibleDeviceModels.slug IN ["device-model-listed"]');
    });

    it.each([
      // Production listed the parts of the S24+ on the pages of both others.
      ['Galaxy S24', 'Galaxy S24+'],
      ['Galaxy S24 Ultra', 'Galaxy S24+'],
      ['Galaxy S23 FE', 'Galaxy S23'],
      ['Latitude 5420 Rugged', 'Latitude 5420'],
      ['DW9520', 'DW9520D1'],
    ])('should not take "%s" for "%s"', async (wanted, listed) => {
      answer([], [model('listed', 'Any', listed)]);

      const result = await service.searchByDevice({
        brand: 'Any',
        model: wanted,
      });

      expect(result).toEqual(nothing);
    });

    it('should accept only the best ranked of the names with a range in front', async () => {
      answer(
        [],
        [
          model('serie-4', 'Bosch', 'Serie 4 WAN28290'),
          model('serie-6', 'Bosch', 'Serie 6 WAN28290'),
        ],
      );

      await service.searchByDevice({ brand: 'Bosch', model: 'WAN28290' });

      expectFilter('compatibleDeviceModels.slug IN ["device-model-serie-4"]');
    });

    it('should ignore case and punctuation when comparing', async () => {
      answer([], [model('nfb', 'Sharp', 'ES-NFB914AWNA-FR')]);

      await service.searchByDevice({
        brand: 'sharp',
        model: 'es nfb914awna fr',
      });

      expectFilter('compatibleDeviceModels.slug IN ["device-model-nfb"]');
    });

    it('should return nothing when neither index knows the name', async () => {
      answer([], []);

      const result = await service.searchByDevice({
        brand: 'Miele',
        model: 'G5000',
      });

      expect(result).toEqual(nothing);
      expect(httpService.post).toHaveBeenCalledTimes(1);
    });

    it('should return a safe fallback and log error on HTTP failure', async () => {
      jest
        .spyOn(httpService, 'post')
        .mockReturnValue(throwError(() => new Error('boom')));

      const result = await service.searchByDevice({
        brand: 'Bosch',
        model: 'BGL8PET2',
      });

      expect(result).toEqual(nothing);
      expect(errorSpy).toHaveBeenCalled();
    });
  });

  // ---------------------------------------------------------------------------
  // multiSearch()
  // ---------------------------------------------------------------------------
  describe('multiSearch', () => {
    const mockMultiResult = {
      results: [
        { indexUid: SPAREPART_INDEX, hits: [] },
        { indexUid: 'app_prod_data_subdomain_device', hits: [] },
        { indexUid: 'app_prod_data_subdomain_repairer', hits: [] },
      ],
    };

    it('should query all 3 indexes with the provided query', async () => {
      jest
        .spyOn(httpService, 'post')
        .mockReturnValue(of({ data: mockMultiResult } as any));

      const result = await service.multiSearch({ q: 'seagate' });

      expect(httpService.post).toHaveBeenCalledWith(
        `${BASE_URL}/multi-search`,
        expect.objectContaining({
          queries: expect.arrayContaining([
            expect.objectContaining({ indexUid: 'app_prod_data_subdomain_sparepart', q: 'seagate' }),
            expect.objectContaining({ indexUid: 'app_prod_data_subdomain_device', q: 'seagate' }),
            expect.objectContaining({ indexUid: 'app_prod_data_subdomain_repairer', q: 'seagate' }),
          ]),
        }),
        expect.any(Object),
      );
      expect(result).toEqual(mockMultiResult);
    });

    it('should return empty results and log error on HTTP failure', async () => {
      jest
        .spyOn(httpService, 'post')
        .mockReturnValue(throwError(() => new Error('Timeout')));

      const result = await service.multiSearch({ q: 'seagate' });

      expect(result).toEqual({ results: [] });
      expect(errorSpy).toHaveBeenCalled();
    });
  });

  // ---------------------------------------------------------------------------
  // Authorization header
  // ---------------------------------------------------------------------------
  describe('Authorization header', () => {
    it('should include the Bearer token in every search request', async () => {
      jest
        .spyOn(httpService, 'post')
        .mockReturnValue(of({ data: { hits: [] } } as any));

      await service.search({ q: 'test' });

      expect(httpService.post).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(Object),
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: 'Bearer test-token',
            'Content-Type': 'application/json',
          }),
        }),
      );
    });
  });
});
