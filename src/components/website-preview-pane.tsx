'use client';

import { useState } from 'react';

/**
 * The live preview embedded in the owner's website settings page. An
 * iframe, not a screenshot: it is the same /preview/[instituteId] route
 * the public site itself renders from (see site-template.tsx), reading
 * the institute's current draft directly — published or not.
 *
 * Deliberately a manual Refresh rather than an automatic one: a Server
 * Action save does not reliably remount this client component, so a
 * silently stale preview would be worse than an honest, explicit button.
 */
export function WebsitePreviewPane({ instituteId }: { instituteId: string }) {
  const [reloadKey, setReloadKey] = useState(0);
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');

  const tab = (active: boolean) =>
    `rounded-[6px] px-2.5 py-1 text-[12.5px] font-medium ${
      active ? 'bg-ink text-white' : 'bg-canvas text-muted hover:text-ink'
    }`;

  return (
    <div className="sticky top-5">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-[13px] font-medium text-ink">Live preview</p>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => setDevice('desktop')} className={tab(device === 'desktop')}>
            Desktop
          </button>
          <button type="button" onClick={() => setDevice('mobile')} className={tab(device === 'mobile')}>
            Mobile
          </button>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="rounded-[6px] border border-line bg-surface px-2.5 py-1 text-[12.5px] font-medium text-ink hover:bg-canvas"
          >
            Refresh
          </button>
        </div>
      </div>
      <div
        className="overflow-auto rounded-[10px] border border-line bg-canvas p-3"
        style={{ height: '75vh' }}
      >
        <iframe
          key={reloadKey}
          src={`/preview/${instituteId}`}
          title="Website preview"
          className="mx-auto block rounded-[6px] bg-white shadow-sm"
          style={{
            width: device === 'mobile' ? 390 : '100%',
            height: device === 'mobile' ? '130%' : '100%',
            border: 'none',
          }}
        />
      </div>
      <p className="mt-2 text-[12px] text-faint">
        Shows your saved draft, including sections not yet published — not necessarily what a
        visitor sees right now. Click Refresh after saving changes.
      </p>
    </div>
  );
}
