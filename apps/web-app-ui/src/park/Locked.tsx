'use client';

import type { ParkApplication } from '@komtru/api-client';
import { Button, EmptyState, ScreenColumn } from '@komtru/ui-kit';
import { APPLICATION_HREF, CHANGES_HREF } from './rules';

/**
 * The step screens edit an application only while the platform says it can be edited (`canEdit`). Past that, an
 * editable form would only fail on save, so the person is shown where the application stands instead.
 */
export function canEditApplication(application: ParkApplication | null): boolean {
  return application === null || application.canEdit;
}

/** A step is shown for a first draft only; a changes-requested application is fixed from PA8 and its field links. */
export function isFirstDraft(application: ParkApplication | null): boolean {
  return application === null || (application.canEdit && application.status === 'DRAFT');
}

export function ParkLocked({ application }: { application: ParkApplication | null }): React.JSX.Element {
  const changes = application?.status === 'CHANGES_REQUESTED';
  return (
    <ScreenColumn>
      <EmptyState
        title="This application can’t be edited right now"
        body="Your hub application is with TrustOps, or already decided. You can see where it stands."
        action={
          <Button asChild>
            <a href={changes ? CHANGES_HREF : APPLICATION_HREF}>See your application</a>
          </Button>
        }
      />
    </ScreenColumn>
  );
}
