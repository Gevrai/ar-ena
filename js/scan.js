// Reads QR codes with the camera, where the browser can do it by itself (BarcodeDetector: Chrome on Android). Elsewhere
// the phone's own camera app still opens links, but nothing else.
export const canScan = async () => {
  try { return 'BarcodeDetector' in window && !!navigator.mediaDevices && (await window.BarcodeDetector.getSupportedFormats()).includes('qr_code'); } catch (e) { return false; }
};

export class Scanner {
  // video: where the picture is shown. found(text): returns true when that was the right one, which ends the scan.
  constructor(video, found) { Object.assign(this, { video, found, over: false }); }

  async start() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
    if (this.over) { stream.getTracks().forEach(t => t.stop()); return; }
    this.stream = this.video.srcObject = stream;
    await this.video.play().catch(() => {});
    this.reader = new window.BarcodeDetector({ formats: ['qr_code'] });
    this.look();
  }

  async look() {
    let seen = [];
    try { if (this.video.videoWidth) seen = await this.reader.detect(this.video); } catch (e) { /* no picture yet */ }
    if (this.over) return;
    for (const { rawValue } of seen) if (rawValue && this.found(rawValue)) { this.stop(); return; }
    setTimeout(() => { if (!this.over) this.look(); }, 120);
  }

  stop() {
    this.over = true;
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    this.video.srcObject = null;
  }
}
