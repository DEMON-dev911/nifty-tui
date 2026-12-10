import { NextResponse } from 'next/server';
import { optionChainService } from '../../../backend/service';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const chain = await optionChainService.getOptionChain();
    return NextResponse.json({
      status: 'ok',
      spot: chain.spot,
      expiry: chain.expiry,
      rows: chain.rows.length,
      isStale: chain.isStale,
      source: chain.source,
      updatedAt: chain.updatedAt,
    });
  } catch (err: any) {
    return NextResponse.json(
      { status: 'error', message: err?.message || 'Unknown error' },
      { status: 500 }
    );
  }
}
