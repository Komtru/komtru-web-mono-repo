'use client';

import { useTradeList } from '@komtru/api-client/react';
import { tradeCodeSchema, TRADE_CODE_EXAMPLE } from '@komtru/shared-types';
import { Button, NoteBanner, ScreenColumn, ScreenHeader, SectionLabel, TextField } from '@komtru/ui-kit';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useCamera } from '../proof/camera';

const CODE_IN_TEXT = /KMT-\d{5,8}(?:-NG)?/i;

/** The Trade Code in what a QR held: the bare code, or a shared link that carries it. Nothing else opens. */
export function codeFromScan(value: string): string | undefined {
  const found = CODE_IN_TEXT.exec(value)?.[0];
  if (found === undefined) return undefined;
  const parsed = tradeCodeSchema.safeParse(found);
  return parsed.success ? parsed.data : undefined;
}

interface Detector {
  detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
}
type DetectorConstructor = new (options: { formats: string[] }) => Detector;

const detectorConstructor = (): DetectorConstructor | undefined =>
  typeof window === 'undefined'
    ? undefined
    : (window as unknown as { BarcodeDetector?: DetectorConstructor }).BarcodeDetector;

const noSubscription = (): (() => void) => () => undefined;
/** Read after mount, as the camera support is: the server cannot know, and a mismatch would break hydration. */
const useCanDetect = (): boolean =>
  useSyncExternalStore(
    noSubscription,
    () => detectorConstructor() !== undefined,
    () => false,
  );

/**
 * SP-M20 (F-031): a QR on a seller's shop or chat opens the trade inside Komtru. The camera is read with the
 * browser's own `BarcodeDetector`; a browser without it, or a refused camera, is told so and the code is typed.
 * A scan only ever goes to `/trades/<code>`, which is the same lookup a typed code gets, so the platform still
 * decides whether this person may see the trade.
 */
export function ScanTradeCode(): React.JSX.Element {
  const router = useRouter();
  const canDetect = useCanDetect();
  // The camera is only switched on in a browser that can read a code from it: a picture nobody reads is a light for nothing.
  const camera = useCamera(canDetect);
  const recent = useTradeList('ALL');
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState(false);
  const [unreadable, setUnreadable] = useState(false);
  const opened = useRef(false);

  const open = (code: string) => {
    if (opened.current) return;
    opened.current = true;
    router.push(`/trades/${code}`);
  };

  const Detector = detectorConstructor();
  const scanning = camera.state === 'live' && Detector !== undefined;
  const attach = camera.attach;
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (!scanning || video === null || Detector === undefined) return;
    let stopped = false;
    const detector = new Detector({ formats: ['qr_code'] });
    const tick = () => {
      if (stopped) return;
      detector
        .detect(video)
        .then((codes) => {
          const code = codes.map((c) => codeFromScan(c.rawValue)).find((c) => c !== undefined);
          if (code !== undefined) open(code);
          else setUnreadable(codes.length > 0);
        })
        .catch(() => undefined)
        .finally(() => {
          if (!stopped && !opened.current) window.setTimeout(tick, 400);
        });
    };
    tick();
    return () => {
      stopped = true;
    };
    // `open` only reads a ref and the router.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanning, video, Detector]);

  const cannot = !canDetect
    ? 'You can’t scan on this device or browser. Type the Trade Code instead.'
    : camera.state === 'unsupported'
      ? 'You can’t scan on this device or browser. Type the Trade Code instead.'
      : camera.state === 'denied'
        ? 'Camera access is off for Komtru. Allow it in your browser settings to scan, or type the Trade Code instead.'
        : camera.state === 'unavailable'
          ? 'There’s no camera Komtru can use right now. Type the Trade Code instead.'
          : undefined;

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const code = codeFromScan(typed);
    if (code === undefined) {
      setProblem(true);
      return;
    }
    open(code);
  };

  const trades = (recent.data?.pages ?? []).flatMap((page) => page.items).slice(0, 3);

  return (
    <ScreenColumn>
      <ScreenHeader title="Scan" backHref="/trades" backLabel="Back to your trades" />
      {cannot === undefined ? (
        <>
          <div className="mb-[14px] overflow-hidden rounded-lg bg-midnight-text">
            <video
              ref={(node) => {
                attach(node);
                setVideo(node);
              }}
              muted
              playsInline
              aria-label="Camera"
              className="h-[300px] w-full object-cover"
            />
          </div>
          <p role="status" className="mb-[12px] text-center text-[12.5px] text-slate">
            {unreadable ? 'That isn’t a Komtru Trade Code.' : 'Point at a Komtru Trade Code'}
          </p>
        </>
      ) : (
        <NoteBanner>{cannot}</NoteBanner>
      )}
      <form onSubmit={submit} noValidate>
        <TextField
          label="Trade Code"
          value={typed}
          placeholder={TRADE_CODE_EXAMPLE}
          autoCapitalize="characters"
          onChange={(event) => {
            setTyped(event.target.value);
            setProblem(false);
          }}
          {...(problem
            ? { helper: `That isn’t a Trade Code. It looks like ${TRADE_CODE_EXAMPLE}.`, invalid: true }
            : {})}
        />
        <Button type="submit" variant="secondary">
          Open
        </Button>
      </form>
      {trades.length > 0 && (
        <>
          <SectionLabel>Recent</SectionLabel>
          <ul className="m-0 list-none p-0">
            {trades.map((trade) => (
              <li key={trade.id} className="mb-[8px]">
                <a
                  href={`/trade/${trade.id}`}
                  className="block rounded-md border border-solid border-border-hairline bg-surface-primary p-[12px] text-[13px]"
                >
                  <b className="block">{trade.tradeCode}</b>
                  <span className="text-[12px] text-slate">
                    {trade.item.title ?? trade.item.categoryName ?? 'Trade'}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
    </ScreenColumn>
  );
}
