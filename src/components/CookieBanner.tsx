import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';

const STORAGE_KEY = 'orvix_cookie_notice_v1';

export const CookieBanner: React.FC = () => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) setVisible(true);
    } catch {
      setVisible(true);
    }
  }, []);

  const acknowledge = (choice: 'essential' | 'dismissed') => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ choice, at: new Date().toISOString() }));
    } catch {
      // ignore
    }
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <aside
      aria-label="Cookie notice"
      className="fixed bottom-4 left-4 right-4 md:left-auto md:right-6 md:max-w-md z-50 bg-[#171717] text-[#FAFAF7] border border-[#363636] rounded-lg p-4 shadow-lg"
    >
      <div className="flex flex-col gap-3">
        <div className="text-xs leading-relaxed text-[#E5E5E5]">
          ORVIX uses strictly essential <span className="font-mono-tabular text-[#FFF21A]">HttpOnly</span> session
          cookies for authentication and local storage only for your theme preference. No third-party tracking cookies are used.{' '}
          <Link to="/legal/cookies" className="underline text-[#A66BFF] hover:text-[#FFF21A]">
            Cookie Notice
          </Link>
        </div>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => acknowledge('dismissed')}
            className="px-3 py-1.5 text-xs font-medium text-[#A3A3A3] hover:text-[#FAFAF7] whitespace-nowrap shrink-0"
          >
            Dismiss
          </button>
          <button
            type="button"
            onClick={() => acknowledge('essential')}
            className="px-3.5 py-1.5 text-xs font-semibold bg-[#FFF21A] text-[#171717] rounded-md hover:opacity-90 whitespace-nowrap shrink-0"
          >
            Accept Essential Only
          </button>
        </div>
      </div>
    </aside>
  );
};
