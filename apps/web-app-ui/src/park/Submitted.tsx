'use client';

import { useMyParkApplication } from '@komtru/api-client/react';
import { Banner, Button, EmptyState, ScreenColumn, StatusHero } from '@komtru/ui-kit';
import { LoadProblem, Loading } from '../account/states';
import { APPLICATION_HREF, STEP_HREF, phaseOf } from './rules';

/**
 * PH6 (T-130): "Submitted, Pending Review", the gap between submit and going live. Drawn only for an application that
 * is with TrustOps; anyone else is pointed back to where their application stands.
 */
export function ParkSubmitted(): React.JSX.Element {
  const application = useMyParkApplication();
  if (application.isPending) {
    return (
      <ScreenColumn>
        <Loading label="Loading your application" lines={3} />
      </ScreenColumn>
    );
  }
  if (application.data === undefined) {
    return (
      <ScreenColumn>
        <LoadProblem what="your application" onRetry={() => void application.refetch()} />
      </ScreenColumn>
    );
  }
  if (phaseOf(application.data) !== 'IN_REVIEW') {
    return (
      <ScreenColumn>
        <EmptyState
          title="Nothing has been submitted"
          body="Your application is not with TrustOps yet."
          action={
            <Button asChild>
              <a href={application.data === null ? STEP_HREF.register : APPLICATION_HREF}>
                Go to your application
              </a>
            </Button>
          }
        />
      </ScreenColumn>
    );
  }
  return (
    <ScreenColumn>
      <StatusHero tone="info" title="Submitted. Pending review">
        A TrustOps specialist is reviewing {application.data?.form.branchName ?? 'your hub'}, usually within
        24 hours. Your hub unlocks automatically once it is approved.
      </StatusHero>
      <Banner tone="info" title="Keep operating elsewhere">
        Your buyer and seller roles are unaffected while the Park Agent application is reviewed.
      </Banner>
      <Button asChild>
        <a href={APPLICATION_HREF}>See application status</a>
      </Button>
    </ScreenColumn>
  );
}
