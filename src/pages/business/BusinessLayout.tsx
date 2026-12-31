import { Outlet } from 'react-router-dom';

// No layout-level top bar: every business page renders its own 40px
// PageFrame-style header (Analytics, Reputation, Business Overview).
// Search/notifications live in the main sidebar (precision sweep 2026-12-31;
// the old Bot/Bell/Search bar duplicated page headers).
export default function BusinessLayout() {
  return (
    <div className="flex flex-col h-full w-full text-sm font-sans relative z-0 bg-bg">
      <main className="flex-1 overflow-hidden flex flex-col w-full relative z-0">
        <div className="flex-1 overflow-auto bg-bg">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
