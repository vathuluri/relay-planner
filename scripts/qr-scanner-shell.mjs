export const qrScannerDialog=`<dialog id="qr-scanner-dialog" aria-labelledby="qr-scanner-title">
 <div class="dialog-heading"><h2 id="qr-scanner-title">Scan a Relay QR</h2><button type="button" class="icon-button" id="qr-scanner-close" aria-label="Close scanner">×</button></div>
 <video id="qr-scanner-video" autoplay muted playsinline aria-label="Live camera preview"></video>
 <p id="qr-scanner-status" role="status" aria-live="polite">Camera images stay on this device. Nothing is recorded or uploaded.</p>
 <button type="button" class="button" id="qr-scanner-retry" hidden>Try again</button>
 <p class="hint">Scan only a sign-in code you requested on your own computer. You will still compare the code and approve sign-in.</p>
</dialog>`;
