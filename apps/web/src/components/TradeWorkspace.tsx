import { useState } from 'react';
import { OrderTicket } from './OrderTicket';
import { PositionMatrix } from './PositionMatrix';
import { OrderPreviewModal } from './OrderPreviewModal';

export function TradeWorkspace() {
  const [tickerReq, setTickerReq] = useState<{
    symbol: string;
    side?: 'BUY' | 'SELL';
    seq: number;
  } | null>(null);

  return (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-5">
          <OrderTicket externalTickerRequest={tickerReq} />
        </div>
        <div className="lg:col-span-7">
          <PositionMatrix
            onSelectSymbol={(symbol, side) =>
              setTickerReq({ symbol, side, seq: Date.now() })
            }
          />
        </div>
      </div>

      <OrderPreviewModal />
    </>
  );
}
