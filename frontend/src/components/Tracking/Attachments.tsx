import { ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionIcon, Loader } from "@mantine/core";
import { DeviceAttachment, trackingService } from "../../services/trackingService";

type Cached = { url: Promise<string>; users: number };
const cache = new Map<string, Cached>();

/**
 * An attachment's file as an object URL. Its route needs the bearer token,
 * which an `<img src>` could not send. Shared while shown, released after.
 */
export const useAttachmentUrl = (id: string) => {
  const [state, setState] = useState<{ url: string | null; failed: boolean }>({ url: null, failed: false });
  useEffect(() => {
    let held = cache.get(id);
    if (!held) {
      held = { url: trackingService.attachmentFile(id).then((blob) => URL.createObjectURL(blob)), users: 0 };
      cache.set(id, held);
    }
    const entry = held;
    entry.users += 1;
    let live = true;
    setState({ url: null, failed: false });
    entry.url.then(
      (url) => live && setState({ url, failed: false }),
      () => live && setState({ url: null, failed: true }),
    );
    return () => {
      live = false;
      entry.users -= 1;
      if (entry.users === 0) {
        cache.delete(id);
        entry.url.then(URL.revokeObjectURL, () => undefined);
      }
    };
  }, [id]);
  return state;
};

/** 182044 → "178 kB", in the reader's language. */
export const formatSize = (bytes: number, locale: string) => {
  const mega = bytes >= 1024 * 1024;
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: mega ? "megabyte" : "kilobyte",
    unitDisplay: "short",
    maximumFractionDigits: mega ? 1 : 0,
  }).format(mega ? bytes / (1024 * 1024) : Math.max(1, bytes / 1024));
};

const BOX = "relative flex items-center justify-center overflow-hidden rounded-lg bg-gray-100 dark:bg-gray-700";

/** A photo: opened full size in a new tab, or, with `onOpen`, its event. */
export const PhotoTile = ({
  attachment,
  className,
  onOpen,
}: {
  attachment: DeviceAttachment;
  className: string;
  onOpen?: () => void;
}) => {
  const { t } = useTranslation();
  const { url, failed } = useAttachmentUrl(attachment.id);
  const label = t("tracking.attachments.open", { name: attachment.originalName });
  if (!url) {
    return (
      <span className={`${BOX} ${className}`} role="img" aria-label={failed ? t("tracking.attachments.unreadable") : label}>
        {failed ? (
          <span className="material-symbols-outlined text-lg text-gray-400" aria-hidden="true">
            broken_image
          </span>
        ) : (
          <Loader size="xs" />
        )}
      </span>
    );
  }
  const image = <img src={url} alt="" className="w-full h-full object-cover" />;
  const focus = "focus:outline-none focus:ring-2 focus:ring-customgreen-500";
  return onOpen ? (
    <button type="button" className={`${BOX} ${className} ${focus}`} aria-label={label} onClick={onOpen}>
      {image}
    </button>
  ) : (
    <a href={url} target="_blank" rel="noopener noreferrer" className={`${BOX} ${className} ${focus}`} aria-label={label}>
      {image}
    </a>
  );
};

/** A file picked and not yet sent: its own preview, or its name. */
export const LocalFileTile = ({ file, className }: { file: File; className: string }) => {
  const [url, setUrl] = useState<string | null>(null);
  const photo = file.type.startsWith("image/");
  useEffect(() => {
    if (!photo) return;
    const made = URL.createObjectURL(file);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [file, photo]);
  return photo ? (
    <span className={`${BOX} ${className}`}>{url && <img src={url} alt={file.name} className="w-full h-full object-cover" />}</span>
  ) : (
    <DocumentTile name={file.name} className={className} />
  );
};

/** A PDF in a grid of tiles: its icon and its name. */
export const DocumentTile = ({ name, className }: { name: string; className: string }) => (
  <span className={`${BOX} ${className} flex-col gap-1 px-2`}>
    <span className="material-symbols-outlined text-2xl text-gray-500 dark:text-gray-300" aria-hidden="true">
      picture_as_pdf
    </span>
    <span className="w-full truncate text-center text-xs text-gray-700 dark:text-gray-200">{name}</span>
  </span>
);

/** The round cross in a tile's corner. */
export const RemoveFileButton = ({ name, onClick }: { name: string; onClick: () => void }) => {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t("tracking.attachments.remove", { name })}
      className="absolute top-1 right-1 flex items-center justify-center w-6 h-6 rounded-full bg-white bg-opacity-90 dark:bg-gray-800 dark:bg-opacity-90 text-gray-700 dark:text-gray-200 shadow hover:text-red-600 focus:outline-none focus:ring-2 focus:ring-customgreen-500"
    >
      <span className="material-symbols-outlined text-base" aria-hidden="true">
        close
      </span>
    </button>
  );
};

/** A PDF as a line: open it, download it, and, when one may, remove it. */
const DocumentRow = ({
  attachment,
  meta,
  onRemove,
}: {
  attachment: DeviceAttachment;
  meta?: ReactNode;
  onRemove?: () => void;
}) => {
  const { t, i18n } = useTranslation();
  const { url, failed } = useAttachmentUrl(attachment.id);
  const name = attachment.originalName;
  return (
    <li className="flex items-center gap-3 rounded-xl border border-gray-200 dark:border-gray-600 p-2.5">
      <span className="flex flex-shrink-0 items-center justify-center w-9 h-9 rounded-lg bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300">
        <span className="material-symbols-outlined text-lg" aria-hidden="true">
          picture_as_pdf
        </span>
      </span>
      <div className="min-w-0 flex-1">
        {url ? (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="block truncate text-sm font-medium text-gray-900 dark:text-white hover:text-customgreen-700 dark:hover:text-customgreen-300 hover:underline focus:outline-none focus:underline"
          >
            {name}
          </a>
        ) : (
          <p className="truncate text-sm font-medium text-gray-900 dark:text-white">{name}</p>
        )}
        <p className="truncate text-xs text-gray-500 dark:text-gray-400">
          {failed ? t("tracking.attachments.unreadable") : formatSize(attachment.sizeBytes, i18n.language)}
          {meta && <> · {meta}</>}
        </p>
      </div>
      {url ? (
        <ActionIcon
          component="a"
          href={url}
          download={name}
          variant="subtle"
          color="gray"
          aria-label={t("tracking.attachments.download", { name })}
        >
          <span className="material-symbols-outlined text-lg">download</span>
        </ActionIcon>
      ) : (
        !failed && <Loader size="xs" />
      )}
      {onRemove && (
        <ActionIcon variant="subtle" color="gray" aria-label={t("tracking.attachments.remove", { name })} onClick={onRemove}>
          <span className="material-symbols-outlined text-lg">delete</span>
        </ActionIcon>
      )}
    </li>
  );
};

/** Under a timeline entry: a few thumbnails and how many PDFs; a tap opens the entry. */
export const AttachmentStrip = ({ attachments, onOpen }: { attachments: DeviceAttachment[]; onOpen: () => void }) => {
  const { t } = useTranslation();
  const photos = attachments.filter((a) => a.kind === "photo");
  const documents = attachments.length - photos.length;
  const shown = photos.slice(0, 4);
  const more = photos.length - shown.length;
  if (!attachments.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {shown.map((a) => (
        <PhotoTile key={a.id} attachment={a} className="w-12 h-12" onOpen={onOpen} />
      ))}
      {more > 0 && (
        <button
          type="button"
          onClick={onOpen}
          className={`${BOX} w-12 h-12 text-sm font-semibold text-gray-600 dark:text-gray-300 focus:outline-none focus:ring-2 focus:ring-customgreen-500`}
          aria-label={t("tracking.attachments.morePhotos", { count: more })}
        >
          +{more}
        </button>
      )}
      {documents > 0 && (
        <button
          type="button"
          onClick={onOpen}
          className="inline-flex items-center gap-1 rounded-full bg-gray-100 dark:bg-gray-700 px-2.5 py-0.5 text-xs text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-600 focus:outline-none focus:ring-2 focus:ring-customgreen-500"
        >
          <span className="material-symbols-outlined text-sm text-gray-500 dark:text-gray-400" aria-hidden="true">
            picture_as_pdf
          </span>
          {t("tracking.attachments.documentCount", { count: documents })}
        </button>
      )}
    </div>
  );
};

/** Photos in a grid, PDFs in a list; `meta` says where each comes from. */
export const AttachmentGallery = ({
  attachments,
  meta,
  onRemove,
}: {
  attachments: DeviceAttachment[];
  meta?: (attachment: DeviceAttachment) => ReactNode;
  onRemove?: (attachment: DeviceAttachment) => void;
}) => {
  const { t } = useTranslation();
  const photos = attachments.filter((a) => a.kind === "photo");
  const documents = attachments.filter((a) => a.kind !== "photo");
  const removable = (a: DeviceAttachment) => (onRemove && a.deletable ? () => onRemove(a) : undefined);
  return (
    <div className="space-y-5">
      {photos.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{t("tracking.attachments.photos")}</h3>
          <ul className="grid grid-cols-3 sm:grid-cols-4 gap-2">
            {photos.map((a) => (
              <li key={a.id} className="relative">
                <PhotoTile attachment={a} className="w-full h-24 sm:h-28" />
                {removable(a) && <RemoveFileButton name={a.originalName} onClick={removable(a)!} />}
                {meta && <p className="mt-1 truncate text-xs text-gray-500 dark:text-gray-400">{meta(a)}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {documents.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{t("tracking.attachments.documents")}</h3>
          <ul className="space-y-2">
            {documents.map((a) => (
              <DocumentRow key={a.id} attachment={a} meta={meta?.(a)} onRemove={removable(a)} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};
