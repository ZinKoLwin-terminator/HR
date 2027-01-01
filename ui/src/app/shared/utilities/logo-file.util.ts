/** The largest company logo: 1 MB, as the API accepts. */
export const MAX_LOGO_BYTES = 1024 * 1024;

/** Why a picked file cannot be a company logo (PNG or JPG, at most 1 MB), or null when it can. */
export function logoFileProblem(file: { type: string; size: number }): string | null {
  if (!['image/png', 'image/jpeg'].includes(file.type)) {
    return 'Choose a PNG or JPG image.';
  }
  if (file.size > MAX_LOGO_BYTES) {
    return 'The image is larger than 1 MB.';
  }
  return null;
}

/** The content of a file as a `data:` URL (the demo keeps logos in the browser). */
export function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('The image could not be read.'));
    reader.readAsDataURL(file);
  });
}
