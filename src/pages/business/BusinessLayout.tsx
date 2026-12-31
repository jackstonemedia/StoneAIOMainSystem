import { Outlet } from 'react-router-dom';

// No layout-level top bar: every business page renders its own header
// in its old arrangement (Analytics, Reputation, Business Overview),
// styled with the new Macro colors/buttons/type. The old duplicate
// Bot/Bell/Search bar stays removed — search and notifications live
// in the main sidebar.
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
