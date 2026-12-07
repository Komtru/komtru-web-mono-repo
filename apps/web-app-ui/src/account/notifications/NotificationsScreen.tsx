'use client';

// NP1 (F-046): what Komtru may tell you, and how.
//
// The backend has had `GET`/`PUT /notification-preferences` since M11 §4.4 and nothing on any
// device called them, so every account on the platform has run on the defaults with no way to
// change one. This is the device half.
//
// THE SHAPE IS A MATRIX, AND IT IS DRAWN AS ROWS OF SWITCHES rather than a grid. Six categories by
// five channels is thirty controls; a real grid needs a header row the width of a phone, and the
// reference draws NP1 as a list. So each category is a group, and its channels are rows inside it.
//
// WHAT IS NOT HERE, and must not be added without the platform changing first:
//   * SECURITY. M11 D2 makes a security-critical message bypass preferences entirely, and the
//     platform answers 422 to an opt-out. It is stated in prose at the top instead of drawn as a
//     locked switch, because a switch that cannot move invites "why not?" and answers nothing.
//   * IN_APP. It is the durable record the bell reads. Turning it off would delete history.
// The server simply never returns either, so this screen renders what it is given and invents
// nothing — `CATEGORY_ORDER` and `CHANNEL_ORDER` only decide the ORDER of what arrived.
//
// SAVING SENDS ONLY WHAT CHANGED. The route takes 1–64 pairs and leaves the rest alone, so a save
// here cannot quietly overwrite a change made in another tab, and `dirty` is what the button acts
// on. See `useSetNotificationPreferences`.
import type { NotificationPreference } from '@komtru/api-client';
import { useNotificationPreferences, useSetNotificationPreferences } from '@komtru/api-client/react';
import {
  ActionStack,
  Button,
  LoadingScreen,
  NoteBanner,
  ReadyBanner,
  RiskBanner,
  ScreenHeader,
  SettingsGroup,
  SettingsRow,
  Toggle,
} from '@komtru/ui-kit';
import { useState } from 'react';
import { AccountPage } from '../AccountPage';
import { CATEGORY_ORDER, CATEGORY_WORDS, CHANNEL_ORDER, CHANNEL_WORDS, preferencesProblem } from './words';

export const NOTIFICATIONS_HREF = '/account/notifications';

const Header = (): React.JSX.Element => (
  <ScreenHeader title="Notifications" backHref="/account" backLabel="Back to your account" />
);

/** `CATEGORY|CHANNEL`, the same key the platform's own `preferenceKey` uses for its cursor. */
const pairKey = (pref: Pick<NotificationPreference, 'category' | 'channel'>): string =>
  `${pref.category}|${pref.channel}`;

export function NotificationsScreen(): React.JSX.Element {
  const saved = useNotificationPreferences();
  const save = useSetNotificationPreferences();

  /**
   * Only the pairs this person has touched, by `CATEGORY|CHANNEL`.
   *
   * Held above the loaded data rather than seeded from it: a full copy of the matrix would be
   * stale the moment the read refreshed, and saving it would push thirty settings when one moved.
   */
  const [changed, setChanged] = useState<Map<string, boolean>>(new Map());
  /**
   * Whether the last save succeeded, and it lives ABOVE every branch below on purpose.
   *
   * F-038's walk and F-016's walk both found the same bug: a confirmation held inside a component
   * that the mutation's own invalidation unmounts is a confirmation nobody ever sees. Saving here
   * invalidates the read this screen branches on, so the flag has to outlive that.
   */
  const [justSaved, setJustSaved] = useState(false);

  if (saved.isPending) {
    return (
      <AccountPage header={<Header />}>
        <LoadingScreen label="Loading your notification settings" />
      </AccountPage>
    );
  }
  if (saved.isError) {
    return (
      <AccountPage header={<Header />}>
        <RiskBanner title="Couldn’t open your notification settings">
          {preferencesProblem(saved.error, 'Check your connection and try again.')}
        </RiskBanner>
        <ActionStack>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              void saved.refetch();
            }}
          >
            Try again
          </Button>
        </ActionStack>
      </AccountPage>
    );
  }

  const byPair = new Map(saved.data.map((pref) => [pairKey(pref), pref.optedIn]));
  /** What the switch shows: this person's unsaved choice if they made one, else the platform's. */
  const valueOf = (key: string): boolean => changed.get(key) ?? byPair.get(key) ?? true;

  const pending = [...changed.entries()].filter(([key, value]) => byPair.get(key) !== value);
  const dirty = pending.length > 0;

  const toggle = (pref: NotificationPreference, next: boolean): void => {
    setJustSaved(false);
    setChanged((previous) => new Map(previous).set(pairKey(pref), next));
  };

  const submit = (): void => {
    if (!dirty || save.isPending) return;
    const body: NotificationPreference[] = pending.map(([key, optedIn]) => {
      const [category, channel] = key.split('|');
      return {
        category: category as NotificationPreference['category'],
        channel: channel as NotificationPreference['channel'],
        optedIn,
      };
    });
    save.mutate(body, {
      onSuccess: () => {
        // Cleared, not kept: once the platform holds them, the read is the truth again.
        setChanged(new Map());
        setJustSaved(true);
      },
    });
  };

  return (
    <AccountPage header={<Header />}>
      <NoteBanner>
        Choose how Komtru reaches you. Anything about your security — a new sign-in, a password change, a
        device added — is always sent, on every channel we have, and cannot be turned off.
      </NoteBanner>

      {justSaved && !dirty && (
        <ReadyBanner title="Saved">Your notification settings are up to date.</ReadyBanner>
      )}

      {save.isError && (
        <p role="alert" className="mt-[12px] text-[12px] text-risk-on-soft">
          {preferencesProblem(save.error, 'We couldn’t save that. Try again.')}
        </p>
      )}

      {CATEGORY_ORDER.filter((category) => saved.data.some((pref) => pref.category === category)).map(
        (category) => (
          <SettingsGroup key={category} label={CATEGORY_WORDS[category].label}>
            <p className="px-[14px] pt-[12px] text-[11.5px] leading-[1.5] text-slate">
              {CATEGORY_WORDS[category].detail}
            </p>
            {CHANNEL_ORDER.filter((channel) =>
              saved.data.some((pref) => pref.category === category && pref.channel === channel),
            ).map((channel) => {
              const pref = { category, channel } as NotificationPreference;
              const key = pairKey(pref);
              const on = valueOf(key);
              return (
                <SettingsRow
                  key={channel}
                  label={CHANNEL_WORDS[channel]}
                  control={
                    <Toggle
                      checked={on}
                      // Named for a screen reader, which hears the switch out of its row.
                      label={`${CHANNEL_WORDS[channel]} for ${CATEGORY_WORDS[category].label}`}
                      onChange={(next) => {
                        toggle({ ...pref, optedIn: next }, next);
                      }}
                    />
                  }
                />
              );
            })}
          </SettingsGroup>
        ),
      )}

      <ActionStack>
        <Button disabled={!dirty || save.isPending} onClick={submit}>
          {save.isPending ? 'Saving…' : 'Save changes'}
        </Button>
      </ActionStack>
    </AccountPage>
  );
}
