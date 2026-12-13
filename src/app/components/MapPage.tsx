import CoverageMap from './CoverageMap';
import svgPaths from '../imports/svg-s5y93igtx2';
import type { LocationValue } from './LocationPicker';
import { PageTitle } from './shared/PageTitle';

interface MapPageProps {
  cartCount: number;
  onBack: () => void;
  onMenuClick: () => void;
  onCartClick: () => void;
  /** The place on the checkout form, if any; the map opens there. */
  initialPlaceId?: string | null;
  /** Hands a chosen village back to checkout. */
  onUseAsDeliveryPlace?: (place: LocationValue) => void;
}

export default function MapPage({
  cartCount,
  onBack,
  onMenuClick,
  onCartClick,
  initialPlaceId,
  onUseAsDeliveryPlace,
}: MapPageProps) {
  return (
    <div className="bg-white relative size-full">
      {/* The map fills the frame below the header. */}
      <div className="absolute inset-x-0 bottom-0 top-[149px]">
        <CoverageMap initialPlaceId={initialPlaceId} onDeliverHere={onUseAsDeliveryPlace} />
      </div>

      <Header cartCount={cartCount} onBack={onBack} onMenuClick={onMenuClick} onCartClick={onCartClick} />
    </div>
  );
}

interface HeaderProps {
  cartCount: number;
  onBack: () => void;
  onMenuClick: () => void;
  onCartClick: () => void;
}

function Header({ cartCount, onBack, onMenuClick, onCartClick }: HeaderProps) {
  return (
    <div className="absolute bg-white h-[149px] left-0 right-0 top-0 z-[1100]">
      <div className="absolute border-[0px_0px_1px] border-neutral-200 border-solid inset-0 pointer-events-none shadow-[0px_0px_20px_0px_rgba(0,0,0,0.1)]" />

      {/* The wordmark every other screen carries; this one had lost it, and
          its menu and basket sat higher than on every other page. */}
      <p className="absolute left-1/2 top-[67px] -translate-x-1/2 -translate-y-1/2 font-serif font-medium text-[24px] leading-none tracking-[-0.24px] text-brand whitespace-nowrap">
        Mu Katale
      </p>

      <div className="absolute left-6 right-6 top-[103px]">
        <div className="flex flex-row font-normal items-center justify-start w-full">
          <PageTitle>Coverage</PageTitle>
          <button
            onClick={onBack}
            className="cursor-pointer flex items-center font-normal not-italic shrink-0 text-brand text-[14px] text-nowrap tracking-[-0.14px] hover:opacity-80 transition-opacity"
          >
            <div className="flex flex-row items-center gap-1">
              <div className="w-3 h-3">
                <svg className="block size-full" fill="none" viewBox="0 0 12 12">
                  <path
                    d="M7.5 9L4.5 6L7.5 3"
                    className="stroke-brand"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <p className="block leading-[24px] whitespace-pre">Back</p>
            </div>
          </button>
        </div>
      </div>

      {/* Hamburger */}
      <button
        onClick={onMenuClick}
        aria-label="Open navigation menu"
        className="absolute left-5 rounded-2xl size-8 top-[49px] flex items-center justify-center cursor-pointer"
      >
        <div className="h-1.5 w-[18px]">
          <svg className="block size-full" fill="none" viewBox="0 0 18 8">
            <line stroke="var(--stroke-0, black)" strokeWidth="1.5" x2="18" y1="1.25" y2="1.25" />
            <line stroke="var(--stroke-0, black)" strokeWidth="1.5" x2="18" y1="7.25" y2="7.25" />
          </svg>
        </div>
      </button>

      {/* Basket */}
      <button
        onClick={onCartClick}
        aria-label="View basket"
        className="absolute right-5 rounded-2xl size-8 top-[49px] cursor-pointer"
      >
        <svg className="block size-full" fill="none" viewBox="0 0 32 32">
          <path d={svgPaths.p2003cd00} fill="var(--fill-0, black)" />
        </svg>
        {cartCount > 0 && (
          <div className="absolute bg-brand left-[17px] rounded-lg size-4 top-[-1px] flex items-center justify-center">
            <p className="text-white text-[9px] leading-none">{cartCount}</p>
          </div>
        )}
      </button>
    </div>
  );
}
