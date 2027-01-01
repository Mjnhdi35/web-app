'use client';

import { Button } from '@web-app/ui/components/button';
import { DataTable, textColumn } from '@web-app/ui/components/data-table';
import { Page } from '@web-app/ui/components/page';
import { Select } from '@web-app/ui/components/select';
import { jobStates, sysJob } from '@web-app/validation';
import { useState } from 'react';
import { useAction } from '../hooks/use-action';
import { useRows } from '../hooks/use-rows';
import { api } from '../lib/client';

const labels = { waiting: 'Waiting', running: 'Running', done: 'Done', failed: 'Failed' } as const;

/** Work done in the background: what waits, what runs, and what needs a person. */
export function Jobs() {
  const [state, setState] = useState('');
  const jobs = useRows(
    'sys_jobs',
    sysJob,
    state === '' ? undefined : { column: 'state', op: 'eq', value: state },
  );
  const action = useAction();
  return (
    <Page title="Jobs" failure={action.failure ?? jobs.error?.message}>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          aria-label="State"
          value={state}
          onChange={(event) => {
            setState(event.target.value);
          }}
        >
          <option value="">Every state</option>
          {jobStates.map((one) => (
            <option key={one} value={one}>
              {labels[one]}
            </option>
          ))}
        </Select>
        <Button
          variant="ghost"
          disabled={jobs.isFetching}
          onClick={() => {
            void jobs.refetch();
          }}
        >
          Refresh
        </Button>
      </div>
      <DataTable
        columns={['kind', 'state', 'attempts', 'due_at', 'ended_at', 'last_error'].map((name) =>
          textColumn(name),
        )}
        rows={jobs.data?.toReversed()}
        actions={(row) =>
          row['state'] === 'failed' && (
            <Button
              variant="ghost"
              disabled={action.busy}
              onClick={() => {
                action.run(() => api.jobs.retry(Number(row['id'])));
              }}
            >
              Try again
            </Button>
          )
        }
      />
    </Page>
  );
}
