'use client';

// TO-PA6: registering a Park hub for an agent who is doing it with a staff member, in person.
//
// Until this screen existed the console could only REVIEW an application somebody else had started,
// so a hub could not be onboarded from here at all — the three `/admin/park/registrations` routes
// had no caller. The applicant-side flow (PH1–PH6) is unchanged and is still the usual way in.
//
// Two things this screen is careful about:
//
//   - **The draft is the staff member's until it is submitted.** So is the evidence: the platform
//     requires every attached file to have been uploaded by the SAME staff member who is
//     registering (`validateDocuments`), which is why the upload happens here and not by sending
//     the agent away to upload something.
//   - **Registering is not approving.** It puts an application into the same queue as every other
//     one, and whoever registered it cannot be the one who reviews it — four eyes, enforced by the
//     platform. Nothing here activates a hub.
//
// No bank or payout field, because hubs are never paid through Komtru (C23, §7.7).
import { ProblemError, UploadError, uploadFile, type ParkDocumentType } from '@komtru/api-client';
import { useApiClient } from '@komtru/app-kit/react';
import { Banner, Button, EmptyState, Select, TextField, cx } from '@komtru/ui-kit';
import Link from 'next/link';
import { useState } from 'react';
import { Panel } from '../identity/VerificationCase';
import { useStaffViewer } from '../shell/viewer';
import {
  registrationCalls,
  useAgentSearch,
  useParkAction,
  useStateCities,
  useStates,
  type AgentCandidate,
} from './hooks';
import { ParkFrame, parkApplicationHref } from './shared';

/** The platform requires this exact category and will refuse anything else (`validateDocuments`). */
const KYC_FILE = { category: 'KYC_DOCUMENT', visibility: 'PRIVATE_OWNER' } as const;
const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';
/** PH3 shows three authorization slots; PH2 shows one for the ID. */
const AUTHORITY_SLOTS = [1, 2, 3] as const;

interface Attached {
  docType: ParkDocumentType;
  slot: number;
  fileId: string;
  name: string;
}

const LEVEL_LABEL: Record<string, string> = {
  UNVERIFIED: 'not verified',
  CONTACT_VERIFIED: 'contact verified',
  IDENTITY_VERIFIED: 'identity verified',
  BUSINESS_VERIFIED: 'business verified',
  ENHANCED: 'enhanced',
};

function Agent({
  chosen,
  onChoose,
}: {
  chosen: AgentCandidate | undefined;
  onChoose: (agent: AgentCandidate | undefined) => void;
}): React.JSX.Element {
  const [term, setTerm] = useState('');
  const [searching, setSearching] = useState(false);
  const results = useAgentSearch(term, searching);

  if (chosen !== undefined) {
    return (
      <div>
        <p className="m-0 text-[12.5px]">
          <b>{chosen.username ?? 'No handle'}</b> · {chosen.publicId}
        </p>
        <p className="mt-[2px] mb-[10px] text-[11.5px] text-slate">
          {chosen.status.toLowerCase()} · {LEVEL_LABEL[chosen.verificationLevel] ?? chosen.verificationLevel}
        </p>
        {chosen.verificationLevel !== 'IDENTITY_VERIFIED' &&
          chosen.verificationLevel !== 'BUSINESS_VERIFIED' &&
          chosen.verificationLevel !== 'ENHANCED' && (
            // Not a blocker here: the identity check is resolved at APPROVAL, not at registration,
            // so a draft can be filled in while the agent is still getting verified. Saying so now
            // is better than a reviewer meeting a 409 later with no idea why.
            <Banner tone="warning">
              This account has not completed identity verification. The application can be registered and
              reviewed, but it cannot be approved until they have.
            </Banner>
          )}
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            onChoose(undefined);
          }}
        >
          Choose a different account
        </Button>
      </div>
    );
  }

  return (
    <div>
      <TextField
        label="Handle or Komtru reference"
        helper="The platform matches a handle or a reference such as KMT-U-QHQ5AM. It does not search by email or name."
        value={term}
        onChange={(event) => {
          setTerm(event.target.value);
          setSearching(false);
        }}
      />
      <Button
        type="button"
        variant="secondary"
        disabled={term.trim().length === 0}
        onClick={() => {
          setSearching(true);
        }}
      >
        Find the account
      </Button>
      {searching && results.isPending && (
        <p role="status" className="mt-[10px] text-[12px] text-slate">
          Searching…
        </p>
      )}
      {searching && results.isError && (
        <Banner tone="risk">
          {results.error instanceof ProblemError && results.error.status === 403
            ? 'Finding an account needs the user search permission. Ask your team lead to review your access.'
            : 'The search did not run. Try again.'}
        </Banner>
      )}
      {searching && results.data?.items.length === 0 && (
        <p className="mt-[10px] text-[12px] text-slate">
          No account matches that. Check the handle or the reference with the agent.
        </p>
      )}
      <ul className="m-0 mt-[10px] list-none p-0">
        {(results.data?.items ?? []).map((item) => (
          <li key={item.id} className="border-t border-solid border-border-hairline first:border-t-0">
            <button
              type="button"
              onClick={() => {
                onChoose(item);
              }}
              className="w-full cursor-pointer border-0 bg-transparent py-[9px] text-left text-[12.5px]"
            >
              <b>{item.username ?? 'No handle'}</b> · {item.publicId}
              <span className="block text-[11.5px] text-slate">
                {item.status.toLowerCase()} · {LEVEL_LABEL[item.verificationLevel] ?? item.verificationLevel}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Evidence({
  attached,
  onAttach,
}: {
  attached: readonly Attached[];
  onAttach: (file: Attached) => void;
}): React.JSX.Element {
  const client = useApiClient();
  const [busy, setBusy] = useState<string | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);

  const pick = (docType: ParkDocumentType, slot: number) => async (file: File) => {
    const key = `${docType}-${String(slot)}`;
    setBusy(key);
    setProblem(undefined);
    try {
      onAttach({ docType, slot, fileId: await uploadFile(client, file, KYC_FILE), name: file.name });
    } catch (error) {
      setProblem(
        error instanceof UploadError && error.reason === 'TOO_LARGE'
          ? `${file.name} is too large. Choose a smaller one.`
          : `${file.name} didn’t upload. Check the connection and try again.`,
      );
    } finally {
      setBusy(undefined);
    }
  };

  const box = (docType: ParkDocumentType, slot: number, label: string) => {
    const here = attached.find((item) => item.docType === docType && item.slot === slot);
    const key = `${docType}-${String(slot)}`;
    return (
      <label
        key={key}
        className={cx(
          'mb-[8px] block cursor-pointer rounded-md border-[1.5px] border-dashed p-[12px] text-center',
          here === undefined ? 'border-border-hairline bg-surface-primary' : 'border-success bg-success-soft',
          'focus-within:outline-[2.5px] focus-within:outline-trust-indigo focus-within:outline-offset-[2px]',
        )}
      >
        <b className="block text-[12px]">{label}</b>
        <span className="text-[10.5px] text-slate">
          {busy === key ? 'Uploading…' : (here?.name ?? 'PDF, JPG, PNG or WebP')}
        </span>
        <input
          type="file"
          accept={ACCEPT}
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file !== undefined) void pick(docType, slot)(file);
          }}
        />
      </label>
    );
  };

  return (
    <div>
      {problem !== undefined && <Banner tone="risk">{problem}</Banner>}
      {box('IDENTITY_DOCUMENT', 1, 'The agent’s ID')}
      <p className="mt-[12px] mb-[6px] text-[12px] font-semibold">
        Proof they may operate from this terminal
      </p>
      {AUTHORITY_SLOTS.map((slot) => box('AUTHORIZATION_EVIDENCE', slot, `Evidence ${String(slot)}`))}
    </div>
  );
}

function Form(): React.JSX.Element {
  const [agent, setAgent] = useState<AgentCandidate | undefined>(undefined);
  const [fields, setFields] = useState({
    operatorName: '',
    branchName: '',
    addressLine: '',
    landmark: '',
    stateId: '',
    cityId: '',
    contactPhone: '',
    applicantFullName: '',
    operatingHours: '',
  });
  const [attached, setAttached] = useState<readonly Attached[]>([]);
  const [created, setCreated] = useState<{ id: string } | undefined>(undefined);

  const states = useStates();
  const cities = useStateCities(fields.stateId === '' ? undefined : fields.stateId);
  const register = useParkAction(registrationCalls.register);
  const submit = useParkAction(registrationCalls.submit);

  const set = (key: keyof typeof fields) => (value: string) => {
    // Changing the state invalidates the city chosen inside the old one.
    setFields((current) => ({ ...current, [key]: value, ...(key === 'stateId' ? { cityId: '' } : {}) }));
  };

  const required = [
    fields.operatorName,
    fields.branchName,
    fields.addressLine,
    fields.stateId,
    fields.cityId,
    fields.contactPhone,
    fields.applicantFullName,
  ];
  const complete = agent !== undefined && required.every((value) => value.trim().length > 0);
  const hasIdentity = attached.some((item) => item.docType === 'IDENTITY_DOCUMENT');
  const hasAuthority = attached.some((item) => item.docType === 'AUTHORIZATION_EVIDENCE');

  const onRegister = (): void => {
    if (agent === undefined) return;
    register.mutate(
      {
        agentUserId: agent.id,
        operatorName: fields.operatorName.trim(),
        branchName: fields.branchName.trim(),
        addressLine: fields.addressLine.trim(),
        stateId: fields.stateId,
        cityId: fields.cityId,
        contactPhone: fields.contactPhone.trim(),
        applicantFullName: fields.applicantFullName.trim(),
        ...(fields.landmark.trim() === '' ? {} : { landmark: fields.landmark.trim() }),
        ...(fields.operatingHours.trim() === '' ? {} : { operatingHours: fields.operatingHours.trim() }),
        documents: attached.map((item) => ({ docType: item.docType, slot: item.slot, fileId: item.fileId })),
      },
      {
        onSuccess: (application) => {
          setCreated({ id: application.id });
        },
      },
    );
  };

  if (created !== undefined) {
    const sent = submit.isSuccess;
    return (
      <Panel heading={sent ? 'Sent for review' : 'Registered as a draft'}>
        <p className="text-[12.5px]">
          {sent
            ? 'It is in the applications queue now. Somebody other than you has to review it — the platform refuses a decision from whoever registered it.'
            : 'The application exists and belongs to you until it is submitted. Submitting puts it in the queue for somebody else to review.'}
        </p>
        {submit.isError && (
          <Banner tone="risk">
            {submit.error instanceof ProblemError && submit.error.status === 422
              ? 'The platform refused: it needs both the agent’s ID and the proof of authorization before it can be submitted. Nothing was lost — open the application and attach what is missing.'
              : 'Submitting did not work. Nothing was lost; the application is still a draft.'}
          </Banner>
        )}
        <div className="mt-[12px] flex gap-[8px]">
          {!sent && (
            <Button
              type="button"
              disabled={submit.isPending}
              onClick={() => {
                submit.mutate({ id: created.id });
              }}
            >
              {submit.isPending ? 'Submitting…' : 'Submit for review'}
            </Button>
          )}
          <Button asChild variant="secondary">
            <Link href={parkApplicationHref(created.id)}>Open the application</Link>
          </Button>
        </div>
      </Panel>
    );
  }

  return (
    <div className="grid gap-[14px] lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start">
      <div>
        <Panel heading="Whose hub is this?">
          <Agent chosen={agent} onChoose={setAgent} />
        </Panel>
        <Panel heading="The terminal">
          <TextField
            label="Motor park or operator"
            helper="The business that runs the terminal, as in God is Good Motors."
            value={fields.operatorName}
            onChange={(event) => {
              set('operatorName')(event.target.value);
            }}
          />
          <TextField
            label="Terminal or branch name"
            value={fields.branchName}
            onChange={(event) => {
              set('branchName')(event.target.value);
            }}
          />
          <TextField
            label="Address"
            value={fields.addressLine}
            onChange={(event) => {
              set('addressLine')(event.target.value);
            }}
          />
          <TextField
            label="Landmark (optional)"
            value={fields.landmark}
            onChange={(event) => {
              set('landmark')(event.target.value);
            }}
          />
          <Select
            label="State"
            value={fields.stateId}
            onChange={(event) => {
              set('stateId')(event.target.value);
            }}
            options={[
              { value: '', label: states.isPending ? 'Loading…' : 'Choose a state' },
              ...(states.data?.items ?? []).map((state) => ({ value: state.id, label: state.name })),
            ]}
          />
          <Select
            label="City"
            helper="Only a city the platform already knows can be chosen. If it is missing, it has to be added to the catalogue first."
            value={fields.cityId}
            disabled={fields.stateId === ''}
            onChange={(event) => {
              set('cityId')(event.target.value);
            }}
            options={[
              {
                value: '',
                label:
                  fields.stateId === ''
                    ? 'Choose a state first'
                    : cities.isPending
                      ? 'Loading…'
                      : 'Choose a city',
              },
              ...(cities.data?.items ?? []).map((city) => ({ value: city.id, label: city.name })),
            ]}
          />
          <TextField
            label="Opening hours (optional)"
            value={fields.operatingHours}
            onChange={(event) => {
              set('operatingHours')(event.target.value);
            }}
          />
        </Panel>
        <Panel heading="The agent, as they will be contacted">
          <TextField
            label="Full name, as on the ID"
            value={fields.applicantFullName}
            onChange={(event) => {
              set('applicantFullName')(event.target.value);
            }}
          />
          <TextField
            label="Phone number"
            value={fields.contactPhone}
            onChange={(event) => {
              set('contactPhone')(event.target.value);
            }}
          />
        </Panel>
        <Panel heading="Evidence">
          <Evidence
            attached={attached}
            onAttach={(file) => {
              setAttached((current) => [
                ...current.filter((item) => !(item.docType === file.docType && item.slot === file.slot)),
                file,
              ]);
            }}
          />
        </Panel>
        {register.isError && (
          <Banner tone="risk">
            {register.error instanceof ProblemError && register.error.status === 403
              ? 'Registering a hub needs the Park management permission. Ask your team lead to review your access.'
              : register.error instanceof ProblemError && register.error.status === 409
                ? 'That account already has an application in flight. Open it from the queue instead of starting a second one.'
                : 'The platform refused what was sent, so nothing was created. Check the details and try again.'}
          </Banner>
        )}
        <div className="mt-[12px] flex gap-[8px]">
          <Button type="button" disabled={!complete || register.isPending} onClick={onRegister}>
            {register.isPending ? 'Registering…' : 'Register the application'}
          </Button>
        </div>
        {!(hasIdentity && hasAuthority) && complete && (
          <p className="mt-[8px] text-[11.5px] text-slate">
            It can be registered without the evidence, but it cannot be submitted for review until both the ID
            and the proof of authorization are attached.
          </p>
        )}
      </div>
      <Panel heading="What registering does">
        <ol className="m-0 list-none p-0 text-[12.5px]">
          {[
            [
              'Starts an application',
              'The same application an agent would have started themselves, in the same queue.',
            ],
            [
              'It is yours until you submit it',
              'The agent’s own routes refuse it while it is a draft. So does the queue.',
            ],
            [
              'Somebody else reviews it',
              'Whoever registered an application cannot decide it. The platform enforces that, not this screen.',
            ],
            [
              'Nothing goes live here',
              'A hub exists, ACTIVE and OPEN, only when an application is approved — and only then does its city start being offered on the ship step.',
            ],
          ].map(([title, body]) => (
            <li
              key={title}
              className="border-t border-solid border-border-hairline py-[9px] first:border-t-0"
            >
              <b>{title}</b>
              <p className="my-[3px] text-slate">{body}</p>
            </li>
          ))}
        </ol>
      </Panel>
    </div>
  );
}

/** TO-PA6. Behind `park.manage`: registering is a write, and `park.view` is only a read. */
export function RegisterParkHub(): React.JSX.Element {
  const { permissions } = useStaffViewer();
  return (
    <ParkFrame
      current="custody"
      title="Register a Park hub"
      description="For an agent doing it with you, in person. It starts an application; it does not approve one."
    >
      {permissions.has('park.manage') ? (
        <Form />
      ) : (
        <EmptyState
          title="Registering a hub is not part of your role"
          body="Your role can review Park applications but not start one. If you need it, ask your team lead to review your access."
        />
      )}
    </ParkFrame>
  );
}
