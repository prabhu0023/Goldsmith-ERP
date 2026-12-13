import { Printer } from 'lucide-react';
import { Button, cn } from '../../ui';
import { useTagPrint } from './useTagPrint';

interface Props {
  tagNos: readonly string[];
  label: string;
  copies?: number;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'primary' | 'secondary' | 'quiet';
  disabled?: boolean;
}

/** Prints the tags of `tagNos` through the print dialog and says what happened, without claiming a label came out. */
export function PrintTagButton({ tagNos, label, copies, size = 'md', variant = 'secondary', disabled }: Props) {
  const { phase, message, printTags, sheet } = useTagPrint();
  const busy = phase === 'preparing' || phase === 'dialog';
  return (
    <>
      <Button
        variant={variant}
        size={size}
        icon={<Printer size={16} aria-hidden="true" />}
        disabled={disabled || busy || tagNos.length === 0}
        onClick={() => void printTags([...tagNos], { copies })}
      >
        {label}
      </Button>
      {message && (
        <p role="status" className={cn('text-sm', phase === 'failed' ? 'text-stop' : 'text-ink-2')}>
          {message}
        </p>
      )}
      {sheet}
    </>
  );
}
