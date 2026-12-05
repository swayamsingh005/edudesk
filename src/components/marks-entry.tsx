'use client';

import { useState } from 'react';
import { useFormStatus } from 'react-dom';
import { Badge } from '@/components/ui';

export interface MarksStudent {
  id: string;
  full_name: string;
  roll_no: string | null;
  /** The API returns a numeric column as a JSON number, so this arrives
   *  as a number over REST and as a string from some drivers. */
  marks: string | number | null;
  absent: boolean;
  status: string;
}

/**
 * Marks entry for one paper.
 *
 * A blank box means "not known yet" and is saved as nothing at all —
 * never as a zero, which would silently wreck a student's total and the
 * batch average. Absence is a separate tick, because an absent student
 * is a different fact from a student who scored nothing.
 */
export function MarksEntry({
  students,
  maxMarks,
  canFinalise,
  locked,
}: {
  students: MarksStudent[];
  maxMarks: number;
  canFinalise: boolean;
  locked: boolean;
}) {
  const [rows, setRows] = useState<Record<string, { marks: string; absent: boolean }>>(() =>
    Object.fromEntries(
      students.map((s) => [
        s.id,
        // Always a string in state: the input is a text field, and a
        // numeric column arrives as a number over the REST API.
        { marks: s.marks === null || s.marks === undefined ? '' : String(s.marks), absent: s.absent },
      ]),
    ),
  );

  const entered = students.filter((s) => {
    const r = rows[s.id];
    return r.absent || r.marks.trim() !== '';
  }).length;
  const overMax = students.filter((s) => {
    const v = Number(rows[s.id].marks);
    return rows[s.id].marks.trim() !== '' && Number.isFinite(v) && v > maxMarks;
  });

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge tone={entered === students.length ? 'good' : 'warn'}>
            {entered} of {students.length} entered
          </Badge>
          <Badge tone="neutral">Out of {maxMarks}</Badge>
        </div>
        {overMax.length > 0 && (
          <span className="text-[13px] font-medium text-bad-700">
            {overMax.length} mark{overMax.length === 1 ? '' : 's'} above the maximum
          </span>
        )}
      </div>

      <ul className="space-y-2">
        {students.map((s) => {
          const row = rows[s.id];
          const value = Number(row.marks);
          const invalid = row.marks.trim() !== '' && (!Number.isFinite(value) || value > maxMarks || value < 0);
          return (
            <li
              key={s.id}
              className="rounded-[12px] border border-line bg-surface px-3.5 py-3 shadow-[var(--shadow-card)]"
            >
              <input type="hidden" name="student_id" value={s.id} />

              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-medium text-ink">
                    {s.full_name}
                  </span>
                  <span className="tnum block text-[12.5px] text-faint">
                    {s.roll_no ?? '—'}
                    {s.status === 'final' && ' · finalised'}
                  </span>
                </span>

                <span className="flex shrink-0 items-center gap-2.5">
                  <input
                    name={`marks_${s.id}`}
                    inputMode="decimal"
                    disabled={row.absent || locked}
                    value={row.marks}
                    onChange={(e) =>
                      setRows((prev) => ({ ...prev, [s.id]: { ...prev[s.id], marks: e.target.value } }))
                    }
                    placeholder="—"
                    aria-label={`Marks for ${s.full_name}, out of ${maxMarks}`}
                    aria-invalid={invalid}
                    className={[
                      'tnum w-20 rounded-[8px] border px-2.5 py-2 text-center text-[16px] font-medium',
                      invalid ? 'border-bad-700 text-bad-700' : 'border-line text-ink',
                      row.absent || locked ? 'bg-line-soft text-faint' : 'bg-surface',
                      'focus:border-brand-600 focus:outline-none',
                    ].join(' ')}
                  />
                  <label className="flex cursor-pointer items-center gap-1.5 text-[13px] text-muted">
                    <input
                      type="checkbox"
                      name={`absent_${s.id}`}
                      checked={row.absent}
                      disabled={locked}
                      onChange={(e) =>
                        setRows((prev) => ({
                          ...prev,
                          [s.id]: { marks: e.target.checked ? '' : prev[s.id].marks, absent: e.target.checked },
                        }))
                      }
                      className="h-4 w-4 rounded border-line"
                    />
                    Absent
                  </label>
                </span>
              </div>
            </li>
          );
        })}
      </ul>

      {!locked && (
        <div className="sticky bottom-0 -mx-4 mt-4 space-y-2 border-t border-line bg-surface px-4 py-3">
          {/* Two submit buttons, each carrying its own `intent`. Only the
              one actually pressed is sent, so saving a draft and
              finalising stay distinct actions. */}
          <IntentButton intent="draft" variant="secondary" pendingLabel="Saving…">
            Save as draft
          </IntentButton>
          {canFinalise ? (
            <IntentButton intent="final" variant="primary" pendingLabel="Finalising…">
              Finalise these marks
            </IntentButton>
          ) : (
            <p className="text-center text-[12.5px] text-faint">
              Your institute owner finalises and publishes results. Save a draft and they will take
              it from there.
            </p>
          )}
        </div>
      )}
    </>
  );
}

function IntentButton({
  intent,
  variant,
  pendingLabel,
  children,
}: {
  intent: 'draft' | 'final';
  variant: 'primary' | 'secondary';
  pendingLabel: string;
  children: React.ReactNode;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      name="intent"
      value={intent}
      disabled={pending}
      className={[
        'w-full rounded-[8px] px-4 py-2.5 text-[15px] font-medium transition-colors disabled:cursor-not-allowed',
        variant === 'primary'
          ? 'bg-brand-600 text-white hover:bg-brand-700 disabled:bg-brand-600/50'
          : 'border border-line bg-surface text-ink hover:bg-canvas disabled:text-faint',
      ].join(' ')}
    >
      {pending ? pendingLabel : children}
    </button>
  );
}
