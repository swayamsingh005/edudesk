'use client';

import { useState } from 'react';
import { Badge } from '@/components/ui';
import { Submit } from '@/components/action-form';

export interface RegisterStudent {
  id: string;
  full_name: string;
  roll_no: string | null;
  /** Mark already saved for this session, if attendance was taken before. */
  existing?: 'present' | 'absent' | 'leave' | null;
}

const MARKS = [
  { value: 'present', short: 'P', label: 'Present' },
  { value: 'absent', short: 'A', label: 'Absent' },
  { value: 'leave', short: 'L', label: 'Leave' },
] as const;

type Mark = (typeof MARKS)[number]['value'];

/**
 * The attendance register.
 *
 * This is the screen a teacher uses every single day, standing up,
 * between classes, on a phone — so it gets the care. Everyone starts
 * marked present, because that is the common case; the teacher taps only
 * the exceptions. The segmented control is a real radio group, so it
 * works with a keyboard and a screen reader, and the running count at
 * the top tells the teacher what they are about to submit.
 */
export function AttendanceRegister({ students }: { students: RegisterStudent[] }) {
  const [marks, setMarks] = useState<Record<string, Mark>>(() =>
    Object.fromEntries(students.map((s) => [s.id, s.existing ?? 'present'])),
  );

  const counts = MARKS.map((m) => ({
    ...m,
    n: students.filter((s) => (marks[s.id] ?? 'present') === m.value).length,
  }));

  function setAll(value: Mark) {
    setMarks(Object.fromEntries(students.map((s) => [s.id, value])));
  }

  return (
    <>
      <div className="sticky top-[60px] z-[5] -mx-4 mb-3 border-b border-line bg-canvas/95 px-4 py-2.5 backdrop-blur">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[13px]">
            {counts.map((c) => (
              <span key={c.value} className="tnum">
                <Badge tone={c.value === 'present' ? 'good' : c.value === 'leave' ? 'warn' : 'bad'}>
                  {c.n} {c.label.toLowerCase()}
                </Badge>
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setAll('present')}
            className="shrink-0 text-[13px] font-medium text-brand-600 hover:underline"
          >
            All present
          </button>
        </div>
      </div>

      <ul className="space-y-2">
        {students.map((s) => {
          const current = marks[s.id] ?? 'present';
          return (
            <li
              key={s.id}
              className="rounded-[12px] border border-line bg-surface px-3.5 py-3 shadow-[var(--shadow-card)]"
            >
              <input type="hidden" name="student_id" value={s.id} />
              <input type="hidden" name={`mark_${s.id}`} value={current} />

              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-medium text-ink">
                    {s.full_name}
                  </span>
                  {s.roll_no && (
                    <span className="tnum block text-[12.5px] text-faint">{s.roll_no}</span>
                  )}
                </span>

                <fieldset className="flex shrink-0 overflow-hidden rounded-[8px] border border-line">
                  <legend className="sr-only">Attendance for {s.full_name}</legend>
                  {MARKS.map((m) => {
                    const active = current === m.value;
                    return (
                      <label
                        key={m.value}
                        className={[
                          'cursor-pointer px-3.5 py-2 text-[14px] font-semibold transition-colors',
                          active
                            ? m.value === 'present'
                              ? 'bg-good-700 text-white'
                              : m.value === 'leave'
                                ? 'bg-warn-700 text-white'
                                : 'bg-bad-700 text-white'
                            : 'bg-surface text-muted hover:bg-canvas',
                        ].join(' ')}
                        title={m.label}
                      >
                        <input
                          type="radio"
                          name={`radio_${s.id}`}
                          value={m.value}
                          checked={active}
                          onChange={() => setMarks((prev) => ({ ...prev, [s.id]: m.value }))}
                          className="sr-only"
                        />
                        <span aria-hidden>{m.short}</span>
                        <span className="sr-only">{m.label}</span>
                      </label>
                    );
                  })}
                </fieldset>
              </div>

              {current !== 'present' && (
                <input
                  name={`remark_${s.id}`}
                  placeholder={current === 'leave' ? 'Reason for leave (optional)' : 'Note (optional)'}
                  className="mt-2.5 w-full rounded-[8px] border border-line bg-canvas px-3 py-1.5 text-[13.5px] text-ink placeholder:text-faint focus:border-brand-600 focus:outline-none"
                />
              )}
            </li>
          );
        })}
      </ul>

      <div className="sticky bottom-0 -mx-4 mt-4 border-t border-line bg-surface px-4 py-3">
        <Submit size="lg" className="w-full" pendingLabel="Saving attendance…">
          Submit attendance for {students.length} students
        </Submit>
        <p className="mt-1.5 text-center text-[12px] text-faint">
          Submitting again for the same class updates this register rather than adding a second one.
        </p>
      </div>
    </>
  );
}
