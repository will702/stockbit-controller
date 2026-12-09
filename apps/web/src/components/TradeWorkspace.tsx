import { useControllerStore } from '../stores/useControllerStore';
import { OrderTicket } from './OrderTicket';
import { PositionMatrix } from './PositionMatrix';
import { OrderPreviewModal } from './OrderPreviewModal';

/** Primary trade execution & multi-account portfolio cockpit. */
export function TradeWorkspace() {
  const ticketDraftSeed = useControllerStore((s) => s.ticketDraftSeed);
  const seedOrderTicket = useControllerStore((s) => s.seedOrderTicket);

  return (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-[76px]">
          <OrderTicket externalTickerRequest={ticketDraftSeed} />
        </div>
        <div className="lg:col-span-7 xl:col-span-8">
          <PositionMatrix
            onSelectSymbol={(symbol, side, price) =>
              seedOrderTicket({ symbol, side, price })
            }
          />
        </div>
      </div>

      <OrderPreviewModal />
    </>
  );
}
