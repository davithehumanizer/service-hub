import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Menu, Modal } from "@mantine/core";
import { QRCodeSVG } from "qrcode.react";
import { passportAddress } from "../../services/passportService";

// Drawn in tenths of a millimetre, on the most common roll of labels.
const WIDTH_MM = 62;
const HEIGHT_MM = 29;
const MARGIN = 20;
const QR = 250;
const TEXT_X = 290;
const TEXT_WIDTH = 310;
/** 300 dpi. */
const PNG_WIDTH = Math.round((WIDTH_MM / 25.4) * 300);
const PNG_HEIGHT = Math.round((HEIGHT_MM / 25.4) * 300);
const MONO = "ui-monospace, Menlo, Consolas, monospace";
const SANS = "Helvetica, Arial, sans-serif";

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** A model's name on two lines at most, cut between words. */
const lines = (text: string, max: number): string[] => {
  const words = text.split(/\s+/).filter(Boolean);
  const first: string[] = [];
  while (words.length && [...first, words[0]].join(" ").length <= max) first.push(words.shift() as string);
  if (!first.length) return [clip(text, max)];
  return words.length ? [first.join(" "), clip(words.join(" "), max)] : [first.join(" ")];
};

const download = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const icon = (name: string) => (
  <span className="material-symbols-outlined text-base" aria-hidden="true">
    {name}
  </span>
);

/**
 * A device's label (docs/device-tracking.md §6.13): its code, its brand and
 * model, a QR of its passport's short address and the site it leads to.
 * Printed alone, or downloaded for any label software.
 */
const DeviceLabel = ({
  code,
  brand,
  model,
  passportPublic,
  onClose,
}: {
  code: string;
  brand: string | null;
  model: string | null;
  passportPublic: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const label = useRef<SVGSVGElement>(null);
  const [exporting, setExporting] = useState(false);
  const address = passportAddress(code);
  // A monospace character is about 0.6 of its size wide; its capitals 0.72 high.
  const codeSize = Math.min(52, TEXT_WIDTH / (code.length * 0.6));
  const codeY = MARGIN + codeSize * 0.72;
  const modelLines = model ? lines(model, 20) : [];
  const modelY = codeY + (brand ? 92 : 56);

  const markup = () => new XMLSerializer().serializeToString(label.current as SVGSVGElement);

  // Only the label goes to the printer, at its size.
  const print = () => {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;width:0;height:0;border:0";
    frame.srcdoc = `<!doctype html><title>${code}</title><style>@page{size:${WIDTH_MM}mm ${HEIGHT_MM}mm;margin:0}html,body{margin:0}body>svg{display:block;width:${WIDTH_MM}mm;height:${HEIGHT_MM}mm}</style>${markup()}`;
    frame.onload = () => {
      const view = frame.contentWindow;
      if (!view) return;
      view.addEventListener("afterprint", () => frame.remove());
      view.focus();
      view.print();
    };
    document.body.appendChild(frame);
  };

  const svg = () => download(new Blob([markup()], { type: "image/svg+xml" }), `${code}.svg`);

  const png = () => {
    setExporting(true);
    const url = URL.createObjectURL(new Blob([markup()], { type: "image/svg+xml" }));
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = PNG_WIDTH;
      canvas.height = PNG_HEIGHT;
      canvas.getContext("2d")?.drawImage(image, 0, 0, PNG_WIDTH, PNG_HEIGHT);
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => {
        if (blob) download(blob, `${code}.png`);
        setExporting(false);
      }, "image/png");
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      setExporting(false);
    };
    image.src = url;
  };

  const format = (name: string, hint: string) => (
    <>
      <span className="block text-sm font-medium">{t(name)}</span>
      <span className="block text-xs text-gray-500 dark:text-gray-400">{t(hint)}</span>
    </>
  );

  return (
    <Modal opened onClose={onClose} title={t("tracking.label.title")} centered>
      <div className="space-y-5">
        <figure className="rounded-lg bg-gray-100 dark:bg-gray-900 px-4 pt-5 pb-3 flex flex-col items-center gap-3">
          <svg
            ref={label}
            xmlns="http://www.w3.org/2000/svg"
            width={`${WIDTH_MM}mm`}
            height={`${HEIGHT_MM}mm`}
            viewBox={`0 0 ${WIDTH_MM * 10} ${HEIGHT_MM * 10}`}
            className="w-full max-w-sm h-auto rounded-sm shadow-sm ring-1 ring-black ring-opacity-10"
            role="img"
            aria-label={t("tracking.label.preview", { code })}
          >
            <rect width={WIDTH_MM * 10} height={HEIGHT_MM * 10} fill="#ffffff" />
            <QRCodeSVG value={address} size={QR} x={MARGIN} y={MARGIN} level="M" marginSize={0} />
            <text x={TEXT_X} y={codeY} fontFamily={MONO} fontWeight={700} fontSize={codeSize} fill="#000000">
              {code}
            </text>
            {brand && (
              <text x={TEXT_X} y={codeY + 56} fontFamily={SANS} fontWeight={700} fontSize={30} fill="#000000">
                {clip(brand, 18)}
              </text>
            )}
            {modelLines.map((line, i) => (
              <text key={i} x={TEXT_X} y={modelY + i * 34} fontFamily={SANS} fontSize={28} fill="#000000">
                {line}
              </text>
            ))}
            {/* Whoever finds the device sees where it leads; a test label shows it. */}
            <text x={TEXT_X} y={MARGIN + QR} fontFamily={SANS} fontSize={22} fill="#000000">
              {clip(window.location.host, 26)}
            </text>
          </svg>
          <figcaption className="text-xs text-gray-600 dark:text-gray-400 text-center">
            {t("tracking.label.printSize", { width: WIDTH_MM, height: HEIGHT_MM })}
          </figcaption>
        </figure>

        <div className="flex items-start gap-3">
          <span
            className="material-symbols-outlined text-xl leading-5 text-gray-500 dark:text-gray-400 flex-shrink-0"
            aria-hidden="true"
          >
            qr_code_scanner
          </span>
          <div className="min-w-0 space-y-1">
            <p className="text-sm text-gray-700 dark:text-gray-300">
              {t(passportPublic ? "tracking.label.opensPublic" : "tracking.label.opensPrivate")}
            </p>
            <p className="font-mono text-xs text-gray-500 dark:text-gray-400 break-all select-all">{address}</p>
          </div>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <Menu position="bottom-end" shadow="md" width={250}>
            <Menu.Target>
              <Button variant="default" loading={exporting} leftSection={icon("download")} rightSection={icon("expand_more")}>
                {t("tracking.label.download")}
              </Button>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={icon("image")} onClick={png}>
                {format("tracking.label.png", "tracking.label.pngHint")}
              </Menu.Item>
              <Menu.Item leftSection={icon("shapes")} onClick={svg}>
                {format("tracking.label.svg", "tracking.label.svgHint")}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
          <Button leftSection={icon("print")} onClick={print}>
            {t("tracking.label.print")}
          </Button>
        </div>
      </div>
    </Modal>
  );
};

export default DeviceLabel;
