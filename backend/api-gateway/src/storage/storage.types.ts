export interface UploadOptions {
  folder: string;
  filename: string;
  mimeType: string;
}

export interface UploadResult {
  url: string;
  key: string;
  /** What was stored: an image loses its metadata on the way. */
  size: number;
}
