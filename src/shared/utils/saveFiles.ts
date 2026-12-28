import { isIosHomeScreenApp } from './homeScreenApp';

/**
 * A download link opened from the iPhone's Home Screen can replace the app with
 * a preview that has no way back, so there the files go through the system's
 * «share» sheet. It opens only right after a tap, and preparing a file takes
 * longer than that counts: see `SaveFilesPrompt`.
 */
export function needsShareSheet(files: File[]): boolean {
  return isIosHomeScreenApp() && typeof navigator.canShare === 'function' && navigator.canShare({ files });
}

export function downloadFiles(files: File[]): void {
  for (const file of files) {
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    link.click();
    // Safari still reads it after the click
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}
