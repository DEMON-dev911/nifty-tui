import { NextRequest, NextResponse } from 'next/server';
import { optionChainService } from '../../../backend/service';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const expiry = searchParams.get('expiry') || undefined;
  const refresh = searchParams.get('refresh') === '1' || searchParams.get('refresh') === 'true';

  try {
    const data = await optionChainService.getOptionChain(expiry, refresh);
    return NextResponse.json(data, {
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to retrieve option chain' },
      { status: 500 }
    );
  }
}
