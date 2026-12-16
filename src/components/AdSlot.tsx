import { useEffect, useRef, useState } from 'react';

const ADSENSE_CLIENT = 'ca-pub-2988340683154911';
const ADSENSE_SLOT = '9125136691';

declare global {
  interface Window {
    adsbygoogle?: Array<Record<string, unknown>>;
  }
}

/**
 * 애드센스 슬롯. 로컬(개발)·스크립트 차단 환경에서는 광고를 부르지 않고
 * 같은 자리에 자체 안내 카드를 보여준다.
 */
export default function AdSlot({ className = '' }: { className?: string }) {
  const insRef = useRef<HTMLModElement>(null);
  const [status, setStatus] = useState<'pending' | 'filled' | 'unfilled'>(
    import.meta.env.PROD ? 'pending' : 'unfilled',
  );

  useEffect(() => {
    if (!import.meta.env.PROD) return;
    try {
      window.adsbygoogle = window.adsbygoogle ?? [];
      window.adsbygoogle.push({});
    } catch {
      setStatus('unfilled');
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      const current = insRef.current?.getAttribute('data-ad-status');
      if (current === 'filled') {
        setStatus('filled');
        window.clearInterval(timer);
      } else if (current === 'unfilled' || Date.now() - startedAt > 5000) {
        setStatus('unfilled');
        window.clearInterval(timer);
      }
    }, 400);
    return () => window.clearInterval(timer);
  }, []);

  if (status === 'unfilled') {
    return (
      <aside className={`ad-slot ad-slot-fallback ${className}`} aria-label="트렌드토픽허브 안내">
        <span>합성과 빌드, 더 해보고 싶다면</span>
        <a href="https://hub.trendtopichub.com" target="_blank" rel="noopener noreferrer">
          무료 웹앱 모음 ↗
        </a>
      </aside>
    );
  }

  return (
    <div className={`ad-slot ${className}`}>
      <span className="ad-slot-label">광고</span>
      <ins
        ref={insRef}
        className="adsbygoogle ad-slot-ins"
        data-ad-client={ADSENSE_CLIENT}
        data-ad-slot={ADSENSE_SLOT}
        data-ad-format="auto"
        data-full-width-responsive="true"
      />
    </div>
  );
}
