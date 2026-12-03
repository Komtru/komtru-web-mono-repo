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
      <StatusHero tone="info" title="Application submitted">
        {application.data?.form.branchName ?? 'Your hub'} is now under review — you’ll be notified the moment
        a TrustOps specialist decides, usually within 24 hours.
      </StatusHero>
      <Banner tone="warning" title="Hub Dashboard is locked until approved">
        You can’t log parcels or validate a handover yet — that unlocks automatically once verified. Your
        buyer and seller roles are unaffected.
      </Banner>
      <Button asChild>
        <a href={APPLICATION_HREF}>See application status</a>
      </Button>
    </ScreenColumn>
  );
}
