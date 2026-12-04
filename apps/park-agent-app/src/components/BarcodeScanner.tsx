'use client';

import { Button } from '@komtru/ui-kit';
import { useEffect, useRef, useState } from 'react';

/** The slice of the platform `BarcodeDetector` this uses, so a test can supply one. */
export interface Detector {
  detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
}
export type DetectorFactory = () => Detector | undefined;

const platformDetector: DetectorFactory = () => {
  const Ctor = (globalThis as { BarcodeDetector?: new (o: { formats: string[] }) => Detector })
    .BarcodeDetector;
  return Ctor === undefined
    ? undefined
    : new Ctor({ formats: ['code_128', 'code_39', 'qr_code', 'ean_13', 'itf'] });
};

/**
 * Scans the waybill with the camera where the browser can (`BarcodeDetector`: Chrome on Android), and says so
 * when it cannot. Typing the code is always available beside it, so scanning is a shortcut and never a gate.
 */
export function BarcodeScanner({
  onDetect,
  detectorFactory = platformDetector,
}: {
  onDetect: (value: string) => void;
  detectorFactory?: DetectorFactory;
}): React.JSX.Element {
  const [mode, setMode] = useState<'idle' | 'scanning' | 'unsupported' | 'denied'>('idle');
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (mode !== 'scanning') return;
    let stopped = false;
    let stream: MediaStream | undefined;
    const detector = detectorFactory();
    const loop = async (): Promise<void> => {
      const element = video.current;
      if (stopped || element === null || detector === undefined) return;
      try {
        const [hit] = await detector.detect(element);
        if (hit !== undefined && hit.rawValue.length > 0) {
          onDetect(hit.rawValue);
          setMode('idle');
          return;
        }
      } catch {
        // A frame that cannot be read is skipped; the next one may.
      }
      setTimeout(() => void loop(), 250);
    };
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (stopped) return;
        if (video.current !== null) {
          video.current.srcObject = stream;
          await video.current.play().catch(() => undefined);
        }
        void loop();
      } catch {
        setMode('denied');
      }
    })();
    return () => {
      stopped = true;
      stream?.getTracks().forEach((track) => {
        track.stop();
      });
    };
  }, [mode, detectorFactory, onDetect]);

  const start = (): void => {
    if (detectorFactory() === undefined || typeof navigator.mediaDevices?.getUserMedia !== 'function') {
      setMode('unsupported');
      return;
    }
    setMode('scanning');
  };

  return (
    <div className="mb-[14px]">
      {mode === 'scanning' && (
        <div className="mb-[8px]">
          <video
            ref={video}
            muted
            playsInline
            aria-label="Camera view for scanning the waybill"
            className="aspect-[4/3] w-full rounded-md bg-midnight-text object-cover"
          />
        </div>
      )}
      <Button type="button" variant="secondary" onClick={mode === 'scanning' ? () => setMode('idle') : start}>
        {mode === 'scanning' ? 'Stop scanning' : 'Scan the waybill barcode'}
      </Button>
      {mode === 'unsupported' && (
        <p role="status" className="mt-[6px] text-[11px] text-slate">
          This phone's browser cannot scan barcodes. Type the code printed on the waybill.
        </p>
      )}
      {mode === 'denied' && (
        <p role="status" className="mt-[6px] text-[11px] text-slate">
          The camera is not available. Allow camera access for this site, or type the code printed on the
          waybill.
        </p>
      )}
    </div>
  );
}
