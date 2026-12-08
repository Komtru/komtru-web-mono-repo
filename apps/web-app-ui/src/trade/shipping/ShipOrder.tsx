'use client';

import type { UploadTarget } from '@komtru/shared-types';
import {
  ProblemError,
  UploadError,
  uploadFile,
  type ParkCoverageHub,
  type ParkShipment,
  type TradeView,
} from '@komtru/api-client';
import {
  tradeKeys,
  useApiClient,
  useDeliveryDeadline,
  useParkCityHubs,
  useReportDelivered,
  useShipOptions,
  useShipSelfArranged,
  useShipViaCompany,
  useShipViaPark,
  useTrade,
} from '@komtru/api-client/react';
import {
  ActionStack,
  Button,
  CodeCard,
  InfoCard,
  InfoRow,
  LoadFailed,
  LoadingScreen,
  NoteBanner,
  OptionCard,
  ReadyBanner,
  RiskBanner,
  ScreenHeader,
  SectionLabel,
  Skeleton,
  StatusHero,
  TextField,
  VersionTimeline,
  WarnBanner,
} from '@komtru/ui-kit';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState } from 'react';
import { isProblem, partyName, platformWords, problemMessage, whenLabel } from '../format';
import { ItemSummary } from '../parts';
import { waybillHref, trackHref } from '../workspace-state';
import { Deadline } from '../workspace/shared';
import { checkPhone, checkPlate, checkWaybill, normalisePlate } from './evidence';
import { ShipMethodChoice, type ShipMethod } from './ShipMethodChoice';
import { useViewportTier, type ViewportTier } from './viewport';

/** Before the escrow is funded the seller is told to wait (X1); the platform's dispatch guard says the same. */
const BEFORE_FUNDING = [
  'DRAFT',
  'PENDING_COUNTERPARTY',
  'UNDER_PROPOSAL_REVIEW',
  'AWAITING_ACCEPTANCE',
  'PENDING_PAYMENT',
];
/** The trade has left the seller's hands: shipped, or on from there towards settlement. */
const SHIPPED_ONWARD = ['SHIPPED', 'UNCONFIRMED_DELIVERY', 'INSPECTION', 'COMPLETED', 'SETTLED', 'DISPUTED'];

/** The layout, read once by the screen and shared with its frame and form so each need not ask the window again. */
const Tier = createContext<ViewportTier>('base');

/** The waybill receipt is the seller's own private evidence for this trade, never public. */
// The dispatch receipt is delivery proof, so it files as PROOF_OF_DELIVERY. See UploadTarget:
// `OTHER` + `PRIVATE_CASE` does not type-check any more, because it never worked.
const RECEIPT: UploadTarget = { category: 'PROOF_OF_DELIVERY', visibility: 'PRIVATE_CASE' };

const tradeHref = (id: string) => `/trade/${id}`;

/** A failure: the risk banner is already a live alert. */
const Alert = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <RiskBanner>{children}</RiskBanner>
);

/**
 * F-026 (Seller-3, X1, X2): the seller hands the item over and says so, with proof. Which state shows is the
 * trade's status: locked until the escrow is funded (X1), the ways to ship while it is `FUNDED`, and the
 * confirmation once it has moved on.
 *
 * All three of the platform's ways are built: a Park hub (F-062), a logistics company (F-066) and the seller's
 * own arrangement. Which are offered is the platform's answer, never this screen's — a city Park does not serve
 * has no Park option, and carries its reason with it.
 */
export function ShipOrder({ id }: { id: string }): React.JSX.Element {
  const tier = useViewportTier();
  return (
    <Tier.Provider value={tier}>
      <ShipOrderByStatus id={id} />
    </Tier.Provider>
  );
}

function ShipOrderByStatus({ id }: { id: string }): React.JSX.Element {
  const trade = useTrade(id);

  if (trade.isPending) {
    // The trade's status chooses between the lock, the ways to ship and the confirmation, and it hasn't
    // arrived. The skeleton fills the frame the Tier already measured rather than clamping itself back
    // to a phone column, but it draws no rail: most of those states are a single column.
    return (
      <Frame title="Ship order" id={id}>
        <LoadingScreen label="Loading the trade" shape="wide" />
      </Frame>
    );
  }
  if (trade.isError) {
    return (
      <LoadFailed
        title="Couldn’t open this trade"
        body={problemMessage(trade.error, 'Check your connection and try again.')}
        {...(isProblem(trade.error, 'NOT_FOUND') ? {} : { onRetry: () => void trade.refetch() })}
      />
    );
  }
  const view = trade.data;
  if (view.yourRole !== 'SELLER') {
    return <Nothing id={id} code={view.tradeCode} why="Only the seller ships a trade." />;
  }
  if (BEFORE_FUNDING.includes(view.status)) return <DispatchLocked trade={view} />;
  if (SHIPPED_ONWARD.includes(view.status)) return <Shipped trade={view} />;
  if (view.status !== 'FUNDED') {
    return <Nothing id={id} code={view.tradeCode} why="This trade isn’t waiting to be shipped." />;
  }
  return <ShipForm trade={view} />;
}

/** X1: the guard, drawn, in the words of where the trade really is. Nothing here can be tapped to ship. */
function DispatchLocked({ trade }: { trade: TradeView }): React.JSX.Element {
  const buyer =
    trade.counterparty === undefined || trade.counterparty === null
      ? undefined
      : partyName(trade.counterparty);
  const funded = trade.status === 'PENDING_PAYMENT';
  const accepting = trade.status === 'AWAITING_ACCEPTANCE';
  const body = funded
    ? `${buyer ?? 'The buyer'} hasn’t funded this trade yet — you’ll be told the moment they do.`
    : accepting
      ? 'This trade hasn’t been accepted yet. Respond to the request first; shipping opens once it is agreed and funded.'
      : 'This trade hasn’t been agreed yet. Shipping opens once it is agreed and the buyer has funded it.';
  return (
    <Frame title={trade.tradeCode} id={trade.id}>
      <WarnBanner title={funded ? 'Dispatch Locked · Awaiting Escrow' : 'Dispatch Locked · Not Yet Agreed'}>
        {body}
      </WarnBanner>
      <ItemSummary trade={trade} />
      <VersionTimeline
        aria-label="Where this trade stands"
        steps={[
          funded
            ? {
                id: 'agreed',
                title: 'Agreement reached',
                ...(trade.acceptedAt === null ? {} : { detail: whenLabel(trade.acceptedAt) }),
                state: 'done' as const,
              }
            : {
                id: 'agreed',
                title: accepting ? 'Waiting for your answer' : 'Agreement',
                detail: accepting ? 'Not yet accepted' : 'Not yet agreed',
                state: 'active' as const,
              },
          {
            id: 'escrow',
            title: 'Escrow locked',
            detail: 'Not yet funded',
            state: funded ? ('active' as const) : ('pending' as const),
          },
          { id: 'shipped', title: 'Shipped / in transit', detail: 'Locked until funded', state: 'pending' },
        ]}
      />
      <ActionStack className="mt-[16px]">
        <Button type="button" disabled>
          Dispatch locked
        </Button>
        {accepting && (
          <Button asChild>
            <a href={tradeHref(trade.id)}>Respond to this request</a>
          </Button>
        )}
        <Button asChild variant="secondary">
          <a href={tradeHref(trade.id)}>Back to the trade</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}

/** The trade is on its way (or reported delivered): the seller can say it arrived, once. */
function Shipped({ trade }: { trade: TradeView }): React.JSX.Element {
  const report = useReportDelivered();
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const reported = trade.status === 'UNCONFIRMED_DELIVERY';
  const wide = useContext(Tier) !== 'base';
  const onReport = () => {
    setProblem(undefined);
    report.mutate(trade.id, {
      onError: (error) => {
        setProblem(platformWords(error, 'We couldn’t report the delivery. Try again.'));
      },
    });
  };
  return (
    <Frame title={`Ship ${trade.tradeCode}`} id={trade.id}>
      {trade.status === 'DISPUTED' ? (
        <p role="status" className="mb-[14px] text-[12.5px] leading-[1.5] text-slate">
          This item has already been handed over.
        </p>
      ) : reported ? (
        <StatusHero tone="success" as="h2" title="Delivery reported">
          The buyer has been asked to confirm it arrived.
        </StatusHero>
      ) : (
        <StatusHero tone="success" as="h2" title="Marked as shipped">
          The buyer can see the item is on its way. Your waybill is kept with the trade. When it has arrived,
          report the delivery so the buyer can confirm.
        </StatusHero>
      )}
      {problem !== undefined && <Alert>{problem}</Alert>}
      <ActionStack>
        {trade.status === 'SHIPPED' && (
          <Button type="button" onClick={onReport} disabled={report.isPending}>
            {report.isPending ? 'Reporting…' : 'Report delivery'}
          </Button>
        )}
        {wide && (
          <Button asChild>
            <a href={trackHref(trade.id)}>Track the delivery</a>
          </Button>
        )}
        <Button asChild variant={trade.status === 'SHIPPED' || wide ? 'secondary' : 'primary'}>
          <a href={tradeHref(trade.id)}>Back to the trade</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}

/** Seller-3 with X2's evidence: waybill number, a photo of the receipt, the driver's phone and the plate. */
function ShipForm({ trade }: { trade: TradeView }): React.JSX.Element {
  const options = useShipOptions(trade.id);
  const deadline = useDeliveryDeadline(trade.id, true);
  const ship = useShipSelfArranged();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const [values, setValues] = useState({ waybill: '', phone: '', plate: '' });
  const [touched, setTouched] = useState<readonly string[]>([]);
  // What the platform said about a field when it refused; cleared the moment the person edits that field.
  const [refused, setRefused] = useState<Record<string, string>>({});
  const [receipt, setReceipt] = useState<{ fileId: string; name: string } | undefined>(undefined);
  const [uploading, setUploading] = useState(false);
  const [failure, setFailure] = useState<string | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  // Which way the seller is shipping. Undefined until they choose, and the choice is ALWAYS asked:
  // the options the platform refuses are part of the answer to "how can I send this?", so they are
  // shown and disabled rather than left out. Before F-066 this was only asked when Park happened to
  // be available, which is why an unserved city went straight to the self-arranged form.
  const [method, setMethod] = useState<ShipMethod | undefined>(undefined);
  const tier = useContext(Tier);
  // The checklist's ticks live here, above the wide and phone layouts, so a resize does not clear them.
  const [ticked, setTicked] = useState<readonly string[]>([]);

  // A 409 means the trade is not where this screen thought it was (shipped meanwhile, or the dispatch guard):
  // read the trade again and let its status choose the screen. The platform's words stay until it does.
  const optionsConflict = options.error instanceof ProblemError && options.error.status === 409;
  useEffect(() => {
    if (optionsConflict) {
      void queryClient.invalidateQueries({ queryKey: tradeKeys.one(trade.id), exact: true });
    }
  }, [optionsConflict, queryClient, trade.id]);

  if (options.isPending) {
    // What follows is the chooser — the way to ship is ALWAYS asked — and the chooser is one column at
    // every width. So the skeleton fills the frame's width without a rail; the dispatch form's two
    // columns are a choice away, not the next thing drawn.
    return (
      <Frame title={`Ship ${trade.tradeCode}`} id={trade.id}>
        <LoadingScreen label="Loading the ways to ship" shape="wide" />
      </Frame>
    );
  }
  if (options.isError) {
    return (
      <Frame title={`Ship ${trade.tradeCode}`} id={trade.id}>
        <Alert>{platformWords(options.error, 'We couldn’t load the ways to ship. Try again.')}</Alert>
        <ActionStack>
          <Button type="button" variant="secondary" onClick={() => void options.refetch()}>
            Try again
          </Button>
        </ActionStack>
      </Frame>
    );
  }
  const own = options.data.options.find((option) => option.kind === 'SELF_ARRANGED' && option.available);
  const { requested } = options.data;
  /** The courier's name as the platform spells it, matched on the id the request carries. */
  const nameOf = (companyId: string): string => {
    const listed = options.data.options.find(
      (option) => option.kind === 'COMPANY' && option.companyId === companyId,
    );
    return listed?.kind === 'COMPANY' ? listed.name : 'the courier';
  };

  // A courier has already been asked. The trade is STILL FUNDED — asking is not shipping — so the
  // dispatch guard lets this screen load exactly as before and the options are still computed.
  // Without this the screen would offer the choice over again on every reload, and a seller who
  // picked a second company would meet a refusal from the platform instead of the truth.
  if (requested !== null) {
    return <AwaitingCourier trade={trade} name={nameOf(requested.companyId)} />;
  }
  // Not one way to ship is on offer. The chooser here would be a page of dead rows with no way out.
  if (!options.data.options.some((option) => option.available)) {
    return (
      <Nothing
        id={trade.id}
        code={trade.tradeCode}
        why="Shipping with your own arrangement isn’t available for this trade. Contact support if you need to ship it."
      />
    );
  }
  if (method === undefined) {
    return (
      <Frame title={`Ship ${trade.tradeCode}`} id={trade.id}>
        <ReadyBanner title="Logistics: ready to ship">
          Funds are protected. Ship to release them to you.
        </ReadyBanner>
        <ItemSummary trade={trade} />
        <SectionLabel>How will you send it?</SectionLabel>
        <ShipMethodChoice options={options.data.options} chosen={method} onChoose={setMethod} />
        <ActionStack className="mt-[16px]">
          <Button asChild variant="secondary">
            <a href={tradeHref(trade.id)}>Back to the trade</a>
          </Button>
        </ActionStack>
      </Frame>
    );
  }
  if (method.kind === 'PARK') {
    return (
      <ParkShipping
        trade={trade}
        {...(own === undefined
          ? {}
          : {
              onBack: () => {
                setMethod(undefined);
              },
            })}
      />
    );
  }
  if (method.kind === 'COMPANY') {
    return (
      <CompanyShipping
        trade={trade}
        companyId={method.companyId}
        name={method.name}
        onBack={() => {
          setMethod(undefined);
        }}
      />
    );
  }
  if (own === undefined) {
    return (
      <Nothing
        id={trade.id}
        code={trade.tradeCode}
        why="Shipping with your own arrangement isn’t available for this trade. Contact support if you need to ship it."
      />
    );
  }

  const checks = {
    waybill: checkWaybill(values.waybill),
    phone: checkPhone(values.phone),
    plate: checkPlate(values.plate),
  };
  const platformKey = { waybill: 'waybillNumber', phone: 'driverPhone', plate: 'vehiclePlate' } as const;
  const errorOf = (field: keyof typeof checks): string | undefined =>
    (touched.includes(field) ? checks[field] : undefined) ?? refused[platformKey[field]];
  const ready =
    checks.waybill === undefined &&
    checks.phone === undefined &&
    checks.plate === undefined &&
    receipt !== undefined;

  const bind = (field: keyof typeof checks, label: string, extra: { inputMode?: 'tel' } = {}) => {
    const error = errorOf(field);
    return {
      label,
      value: values[field],
      autoComplete: 'off',
      ...extra,
      invalid: error !== undefined,
      ...(error === undefined ? {} : { helper: error }),
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
        setValues((current) => ({ ...current, [field]: event.target.value }));
        setRefused((current) => ({ ...current, [platformKey[field]]: '' }));
      },
      onBlur: () => {
        setTouched((current) => (current.includes(field) ? current : [...current, field]));
      },
    };
  };

  const onReceipt = async (file: File | undefined) => {
    if (file === undefined) return;
    setFailure(undefined);
    setUploading(true);
    try {
      const fileId = await uploadFile(client, file, RECEIPT);
      setReceipt({ fileId, name: file.name });
    } catch (error) {
      setFailure(
        error instanceof UploadError && error.reason === 'TOO_LARGE'
          ? `${file.name} is too large. Choose a smaller photo.`
          : `${file.name} didn’t upload. Check your connection and add it again.`,
      );
    } finally {
      setUploading(false);
    }
  };

  const onShip = () => {
    if (receipt === undefined || !ready) return;
    setProblem(undefined);
    setRefused({});
    ship.mutate(
      {
        id: trade.id,
        waybillNumber: values.waybill.trim(),
        receiptFileId: receipt.fileId,
        driverPhone: values.phone.trim(),
        vehiclePlate: normalisePlate(values.plate),
      },
      {
        onError: (error) => {
          if (error instanceof ProblemError && error.status === 409) {
            void queryClient.invalidateQueries({ queryKey: tradeKeys.one(trade.id), exact: true });
          }
          const fields = error instanceof ProblemError ? (error.problem.errors ?? []) : [];
          if (fields.length > 0) {
            const byPath = Object.fromEntries(fields.map((item) => [item.path, item.message]));
            setRefused(byPath);
            if (byPath.receiptFileId !== undefined) {
              setReceipt(undefined);
              setFailure(`${byPath.receiptFileId}. Add the receipt photo again.`);
            }
          } else {
            setProblem(platformWords(error, 'We couldn’t mark it shipped. Try again.'));
          }
        },
      },
    );
  };

  const deadlineStrip = (
    <Deadline label="Ship by" noun="delivery deadline" query={deadline} at={deadline.data?.deadline?.dueAt} />
  );
  const evidence = (
    <>
      <SectionLabel>{tier === 'base' ? 'Waybill and driver' : 'Proof of dispatch'}</SectionLabel>
      <TextField {...bind('waybill', 'Waybill number')} />
      <ReceiptPicker
        receipt={receipt}
        uploading={uploading}
        failure={failure}
        onPick={(file) => void onReceipt(file)}
        onClear={() => {
          setReceipt(undefined);
        }}
      />
      <TextField {...bind('phone', 'Driver or rider phone', { inputMode: 'tel' })} />
      <TextField {...bind('plate', 'Vehicle registration plate')} />
      {problem !== undefined && <Alert>{problem}</Alert>}
    </>
  );
  const shipLabel = ship.isPending ? 'Marking as shipped…' : 'Mark as shipped';

  if (tier !== 'base') {
    return (
      <Frame
        title={`Ship ${trade.tradeCode}`}
        id={trade.id}
        wide={{ title: `Dispatch ${trade.tradeCode}`, subtitle: DISPATCH_SUBTITLE }}
      >
        <div className="grid gap-[16px] md:grid-cols-[minmax(0,1fr)_minmax(0,260px)] lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <ReadyBanner title="Logistics: ready to ship">
              Funds are protected. Ship to release them to you.
            </ReadyBanner>
            <HandoverChecklist ticked={ticked} onTick={setTicked} />
            {evidence}
          </div>
          <aside aria-label="Order and route" className="min-w-0">
            {deadlineStrip}
            <ItemSummary trade={trade} />
            <SectionLabel>How it travels</SectionLabel>
            <NoteBanner>
              You arrange the delivery yourself. Collection is confirmed from the waybill, so keep the
              receipt.
            </NoteBanner>
            <p className="mb-0 mt-[10px] text-[12px]">
              <a href={waybillHref(trade.id)} className="font-semibold text-info-on-soft">
                Hand over step by step
              </a>
            </p>
          </aside>
        </div>
        <ActionStack className="mt-[16px] md:flex-row-reverse md:justify-start">
          <Button type="button" onClick={onShip} disabled={!ready || uploading || ship.isPending}>
            {ship.isPending ? shipLabel : 'Mark as dispatched'}
          </Button>
          <Button asChild variant="secondary">
            <a href={TRADES_HREF}>Back to trades</a>
          </Button>
        </ActionStack>
      </Frame>
    );
  }

  return (
    <Frame title={`Ship ${trade.tradeCode}`} id={trade.id}>
      <ReadyBanner title="Logistics: ready to ship">
        Funds are protected. Ship to release them to you.
      </ReadyBanner>
      {deadlineStrip}
      <ItemSummary trade={trade} />
      <NoteBanner>
        You arrange the delivery yourself. Collection is confirmed from the waybill, so keep the receipt.
      </NoteBanner>
      <HandoverChecklist ticked={ticked} onTick={setTicked} />
      {evidence}
      {/*
        X2 "Hand Over", the same way out the wide layout offers. It belongs on the phone most of
        all: X2 is a MOBILE WEB screen in the reference, and until the chooser was routed to on a
        phone the seller reached it from the dispatch step's "Add waybill details". That step is no
        longer drawn, so without this link the phone would have no way to the step-by-step handover
        at all — which is the same shape of defect as the one dropping the branch just fixed.
      */}
      <p className="mb-[14px] mt-[-4px] text-[12px]">
        <a href={waybillHref(trade.id)} className="font-semibold text-info-on-soft">
          Hand over step by step
        </a>
      </p>
      <ActionStack>
        <Button type="button" onClick={onShip} disabled={!ready || uploading || ship.isPending}>
          {shipLabel}
        </Button>
        <Button asChild variant="secondary">
          <a href={tradeHref(trade.id)}>Back to the trade</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}

const TRADES_HREF = '/trades';
const DISPATCH_SUBTITLE = 'Payment is protected. Confirm the route and hand the item over.';
/** The reminders DX-19 draws, at every width since the phone's own dispatch step stopped being routed to. */
const CHECKLIST = ['Package sealed and labelled', 'Waybill or courier receipt ready'] as const;

/**
 * DX-19's handover checklist: the seller's own reminder before the item leaves. Ticking opens nothing; the
 * evidence fields and the platform's own guards are what let the item ship.
 */
function HandoverChecklist({
  ticked,
  onTick,
}: {
  ticked: readonly string[];
  onTick: (ticked: readonly string[]) => void;
}): React.JSX.Element {
  return (
    <fieldset className="mb-[14px] min-w-0 border-0 p-0" aria-label="Handover checklist">
      <legend className="mb-[8px] p-0">
        <SectionLabel>Handover checklist</SectionLabel>
      </legend>
      {CHECKLIST.map((item) => (
        <label
          key={item}
          className="mb-[8px] flex cursor-pointer items-start gap-[10px] rounded-md border-[1.5px] border-solid border-border-hairline bg-surface-primary p-[12px] text-[12.5px] font-semibold has-[:checked]:border-trust-indigo has-[:checked]:bg-trust-indigo-soft"
        >
          <input
            type="checkbox"
            className="mt-[1px] h-[16px] w-[16px] shrink-0 accent-trust-indigo"
            checked={ticked.includes(item)}
            onChange={(event) => {
              onTick(event.target.checked ? [...ticked, item] : ticked.filter((entry) => entry !== item));
            }}
          />
          {item}
        </label>
      ))}
    </fieldset>
  );
}

/** One photo of the waybill receipt: picked, uploaded straight to private storage, and shown by its file name. */
export function ReceiptPicker({
  receipt,
  uploading,
  failure,
  onPick,
  onClear,
}: {
  receipt: { fileId: string; name: string } | undefined;
  uploading: boolean;
  failure: string | undefined;
  onPick: (file: File | undefined) => void;
  onClear: () => void;
}): React.JSX.Element {
  return (
    <div className="mb-[14px]">
      {failure !== undefined && <Alert>{failure}</Alert>}
      <label className="block cursor-pointer rounded-md border-[1.5px] border-dashed border-border-hairline bg-surface-primary p-[16px] text-center focus-within:outline-[2.5px] focus-within:outline-trust-indigo focus-within:outline-offset-[2px]">
        <b className="block text-[12px]">
          {uploading
            ? 'Uploading…'
            : receipt === undefined
              ? 'Waybill receipt photo'
              : 'Replace the receipt photo'}
        </b>
        <span role="status" className="sr-only">
          {uploading ? 'Uploading the receipt photo' : ''}
        </span>
        <span className="text-[10.5px] text-slate">
          A clear photo of the receipt the courier or park gave you
        </span>
        <input
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(event) => {
            onPick(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
      </label>
      {receipt !== undefined && (
        <p className="mt-[8px] flex items-center justify-between text-[12px] text-midnight-text">
          <span>{receipt.name}</span>
          <button type="button" className="text-slate underline" onClick={onClear}>
            Remove<span className="sr-only"> {receipt.name}</span>
          </button>
        </p>
      )}
    </div>
  );
}

function Nothing({ id, code, why }: { id: string; code: string; why: string }): React.JSX.Element {
  return (
    <Frame title={`Ship ${code}`} id={id}>
      <p className="mb-[14px] text-[12.5px] leading-[1.5] text-slate">{why}</p>
      <ActionStack>
        <Button asChild variant="secondary">
          <a href={tradeHref(id)}>Back to the trade</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}

function Frame({
  title,
  id,
  wide,
  children,
}: {
  title: string;
  id: string;
  /** DX-19 and TX-12's own header, drawn from a tablet up in place of the phone's centred title. */
  wide?: { title: string; subtitle: string };
  children: React.ReactNode;
}): React.JSX.Element {
  const tier = useContext(Tier);
  // One root across the widths, so a resize keeps the form beneath it; only the header is swapped.
  return (
    <div
      className={
        tier === 'base' ? 'mx-auto w-full max-w-[480px]' : 'mx-auto w-full md:max-w-[760px] lg:max-w-none'
      }
    >
      {tier === 'base' ? (
        <ScreenHeader title={title} backHref={tradeHref(id)} backLabel="Back to the trade" />
      ) : (
        <>
          <a
            href={tradeHref(id)}
            className="mb-[8px] inline-block text-[12px] font-semibold text-info-on-soft"
          >
            ‹ Back to the trade
          </a>
          <header className="mb-[16px]">
            <h1 className="m-0 text-[19px] font-semibold">{wide?.title ?? title}</h1>
            {wide !== undefined && <p className="m-0 mt-[2px] text-[12.5px] text-slate">{wide.subtitle}</p>}
          </header>
        </>
      )}
      {children}
    </div>
  );
}

/**
 * X3 (F-066): the seller hands the trade to one of the listed logistics companies.
 *
 * Nothing is sent until the button is pressed, because asking a courier is a real request on their
 * board — `POST /trades/:id/ship/company` creates a package they have to accept or refuse — and one
 * company at a time: the platform refuses a second while the first is live, so the confirmation
 * step is what keeps a mis-tap from becoming a refusal the seller has to read their way out of.
 *
 * No price and no quote. What a company charges is not part of this contract (m2 §11), so there is
 * no amount on this screen to be wrong about.
 */
function CompanyShipping({
  trade,
  companyId,
  name,
  onBack,
}: {
  trade: TradeView;
  companyId: string;
  name: string;
  onBack: () => void;
}): React.JSX.Element {
  const ask = useShipViaCompany();
  const [asked, setAsked] = useState(false);
  const [problem, setProblem] = useState<string | undefined>(undefined);

  if (asked) return <AwaitingCourier trade={trade} name={name} />;

  const onAsk = (): void => {
    setProblem(undefined);
    ask.mutate(
      { id: trade.id, companyId },
      {
        onSuccess: () => {
          setAsked(true);
        },
        onError: (error) => {
          setProblem(platformWords(error, `We couldn’t ask ${name}. Try again.`));
        },
      },
    );
  };

  return (
    <Frame title={`Ship ${trade.tradeCode}`} id={trade.id}>
      <ReadyBanner title="Logistics: ready to ship">
        Funds are protected. Ship to release them to you.
      </ReadyBanner>
      <ItemSummary trade={trade} />
      <SectionLabel>Hand it to a courier</SectionLabel>
      <p className="mb-[14px] text-[12.5px] leading-[1.5] text-slate">
        {name} will be asked to collect the item from you. They accept the job first, then come for it — so
        the item is still yours, and the trade still funded, until a courier actually has it. What they charge
        is between you and them; Komtru does not hold or collect it.
      </p>
      {problem !== undefined && <Alert>{problem}</Alert>}
      <ActionStack className="mt-[16px]">
        <Button type="button" onClick={onAsk} disabled={ask.isPending}>
          {ask.isPending ? 'Asking…' : `Ask ${name} to collect it`}
        </Button>
        <Button type="button" variant="secondary" onClick={onBack}>
          Choose another way
        </Button>
      </ActionStack>
    </Frame>
  );
}

/**
 * The wait between asking a courier and a courier accepting.
 *
 * Reached two ways and they must read the same: straight after the ask, and on any later visit,
 * from the `requested` package on the ship options. The trade is FUNDED throughout — nothing has
 * shipped — so this screen never says "shipped" and never offers the choice again.
 */
function AwaitingCourier({ trade, name }: { trade: TradeView; name: string }): React.JSX.Element {
  return (
    <Frame title={`Ship ${trade.tradeCode}`} id={trade.id}>
      <StatusHero tone="info" as="h2" title={`Waiting for ${name}`}>
        {name} has been asked to collect this item. They accept the job first and then come for it; until a
        courier has it, the item is still yours and the funds stay protected.
      </StatusHero>
      <ItemSummary trade={trade} />
      <NoteBanner>
        If they turn the job down you can choose another way to ship — this screen will say so.
      </NoteBanner>
      <ActionStack className="mt-[16px]">
        <Button asChild variant="secondary">
          <a href={tradeHref(trade.id)}>Back to the trade</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}

/** The delivery address's city, which is the city whose hubs the buyer can reach. */
const cityIdOf = (snapshot: unknown): string | undefined => {
  const value = (snapshot as { city_id?: unknown } | null | undefined)?.city_id;
  return typeof value === 'string' && value.length > 0 ? value : undefined;
};

const hubLine = (hub: ParkCoverageHub): string =>
  hub.landmark === null ? hub.addressLine : `${hub.addressLine} · ${hub.landmark}`;

/**
 * X2's Park branch (F-062): the seller picks the hub the buyer will collect from, and gets their own drop-off
 * PIN for it.
 *
 * The trade does not ship here. It stays funded and awaiting shipment until an agent at the hub logs the parcel
 * in against this PIN, because until then the seller still has the item — so the confirmation says exactly
 * that, and never "shipped".
 *
 * One hub, not two: the seller carries the parcel to the collection hub themselves, which is the null origin
 * the platform normalises to one hub at both ends. Dropping at a different hub for onward transit is a later
 * ticket's screen, and the field is optional on the route for it.
 *
 * No money: the cash handling fee is settled between the buyer and the agent at the counter and nothing here
 * reads or shows an amount (C23).
 */
function ParkShipping({ trade, onBack }: { trade: TradeView; onBack?: () => void }): React.JSX.Element {
  const cityId = cityIdOf(trade.terms?.deliveryAddress);
  const hubs = useParkCityHubs(cityId);
  const ship = useShipViaPark();
  const [hubId, setHubId] = useState<string | undefined>(undefined);
  const [parcel, setParcel] = useState<ParkShipment['parcel'] | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);

  if (parcel !== undefined) {
    return (
      <Frame title={`Ship ${trade.tradeCode}`} id={trade.id}>
        <StatusHero tone="success" as="h2" title="Hub chosen — drop it off next">
          Take the item to the hub below and give the agent this PIN. The buyer is told it is on its way the
          moment the agent logs it in; until then the item is still yours.
        </StatusHero>
        <CodeCard label="Your drop-off PIN" code={parcel.dropoffPin} />
        <p className="mb-[14px] text-[11.5px] leading-[1.6] text-trust-gray">
          Only give this to the agent, in person, at the hub — never over the phone.
        </p>
        <SectionLabel>Drop off at</SectionLabel>
        <InfoCard aria-label="Drop-off hub">
          <InfoRow title={parcel.dropoffHub.name} detail={hubLine(parcel.dropoffHub)} />
          {parcel.dropoffHub.operatingHours !== null && (
            <InfoRow title="Open" detail={parcel.dropoffHub.operatingHours} />
          )}
        </InfoCard>
        <ActionStack>
          <Button asChild>
            <a href={tradeHref(trade.id)}>Back to the trade</a>
          </Button>
        </ActionStack>
      </Frame>
    );
  }

  const onShip = () => {
    if (hubId === undefined) return;
    setProblem(undefined);
    ship.mutate(
      { id: trade.id, destinationHubId: hubId },
      {
        onSuccess: (result) => {
          setParcel(result.parcel);
        },
        onError: (error) => {
          setProblem(platformWords(error, 'We couldn’t set this trade up for a Park hub. Try again.'));
        },
      },
    );
  };

  return (
    <Frame title={`Ship ${trade.tradeCode}`} id={trade.id}>
      <ItemSummary trade={trade} />
      <NoteBanner>
        The buyer collects this from the hub with a PIN of their own. The agent checks that PIN before handing
        it over, and the handover is what moves the trade on.
      </NoteBanner>
      <SectionLabel>Which hub will the buyer collect from?</SectionLabel>
      {hubs.isPending ? (
        <Skeleton width="full" lines={3} />
      ) : hubs.isError ? (
        <>
          <Alert>{platformWords(hubs.error, 'We couldn’t load the hubs for this city. Try again.')}</Alert>
          <ActionStack>
            <Button type="button" variant="secondary" onClick={() => void hubs.refetch()}>
              Try again
            </Button>
          </ActionStack>
        </>
      ) : hubs.data.items.length === 0 ? (
        <WarnBanner title="No hub is taking parcels in that city right now">
          Park can’t carry this one today. Ship it yourself, or try again later.
        </WarnBanner>
      ) : (
        <>
          {hubs.data.items.map((hub) => (
            <OptionCard
              key={hub.id}
              name="park-hub"
              value={hub.id}
              checked={hubId === hub.id}
              onChange={() => {
                setHubId(hub.id);
              }}
            >
              <b className="block">{hub.name}</b>
              <span className="text-[11px] text-slate">{hubLine(hub)}</span>
            </OptionCard>
          ))}
          {problem !== undefined && <Alert>{problem}</Alert>}
        </>
      )}
      <ActionStack className="mt-[16px]">
        <Button
          type="button"
          onClick={onShip}
          disabled={hubId === undefined || ship.isPending || hubs.isPending}
        >
          {ship.isPending ? 'Setting it up…' : 'Use this hub'}
        </Button>
        {onBack !== undefined && (
          <Button type="button" variant="secondary" onClick={onBack}>
            Ship it myself instead
          </Button>
        )}
        <Button asChild variant="secondary">
          <a href={tradeHref(trade.id)}>Back to the trade</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}
