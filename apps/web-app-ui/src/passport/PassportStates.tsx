'use client';

import { ProblemError } from '@komtru/api-client';
import { EmptyState, LoadFailed, ScreenColumn, Skeleton } from '@komtru/ui-kit';

export function PassportLoading(): React.JSX.Element {
  return (
    <ScreenColumn>
      <div role="status" aria-label="Loading the Trust Passport" aria-busy="true">
        <Skeleton width="full" lines={4} />
      </div>
    </ScreenColumn>
  );
}

/** A passport that is not there, and a read that failed, are different answers: only the second is worth retrying. */
export function PassportFailed({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry: () => void;
}): React.JSX.Element {
  if (error instanceof ProblemError && error.status === 404) {
    return (
      <ScreenColumn>
        <EmptyState
          title="There’s no Trust Passport here"
          body="The link may be mistyped, or this person has chosen not to be found. Ask them to send it again."
        />
      </ScreenColumn>
    );
  }
  return (
    <LoadFailed
      title="Couldn’t load this Trust Passport"
      body="Check your connection and try again."
      onRetry={onRetry}
    />
  );
}
