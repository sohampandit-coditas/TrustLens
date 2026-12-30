import { CheckOut } from './api/models/check-out';
import { BenchView } from '../scene/view';

export interface CheckWords {
  title: string;
  line: string;
  done: number;
  outcome: BenchView['outcome'];
}

const FINISHED = ['complete', 'complete_with_gaps', 'failed', 'cancelled'];

export const isOver = (status: string): boolean => FINISHED.includes(status);

/** The title, the one line under it, and how far the light has got. */
export function checkWords(check: CheckOut, lost: boolean): CheckWords {
  const done = check.stages.length;
  const words = (title: string, line: string, outcome: CheckWords['outcome'] = 'running') => ({
    title,
    line: lost && outcome === 'running' ? 'Connection lost. Trying to reconnect.' : line,
    done,
    outcome,
  });

  switch (check.status) {
    case 'queued':
      return words('Getting the code', check.reason ?? 'Waiting for the scanner');
    case 'scanning':
      return done
        ? words('Scanning', 'Looking for security problems and slow code')
        : words('Getting the code', 'Downloading the public copy from GitHub');
    case 'investigating': {
      const far = check.progress;
      return words(
        'Double-checking',
        far?.checked
          ? `${far.checked} of ${far.total} possible problems checked`
          : 'Taking a second look at what the scanners found',
      );
    }
    case 'verifying':
      return words(
        'Double-checking',
        check.progress
          ? `Trying to disprove ${check.progress.checked} of ${check.progress.total} answers`
          : 'Trying to disprove the answers',
      );
    case 'reporting':
      return words('Writing the report', 'Putting the results in plain words');
    case 'purging':
      return words('Writing the report', 'Deleting the code');
    case 'complete':
      return words('Ready', 'The code has been deleted. Your report is kept.', 'ready');
    case 'complete_with_gaps': {
      const [first = 'Something was not checked.', ...rest] = check.gaps;
      const more = rest.length ? ` And ${rest.length} more, listed in the report.` : '';
      return words('Ready, with gaps', `Not checked: ${first}${more}`, 'ready');
    }
    case 'cancelled':
      return words('Stopped', 'Nothing was saved. The code is deleted.', 'stopped');
    default:
      return words('Could not finish', check.reason ?? 'Something went wrong.', 'failed');
  }
}
