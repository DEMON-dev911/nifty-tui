import { NextRequest, NextResponse } from 'next/server';
import { optionChainService } from '../../../backend/service';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const limitParam = searchParams.get('limit');
  const limit = limitParam ? Math.min(200, Math.max(10, parseInt(limitParam, 10))) : 60;

  try {
    const history = optionChainService.getHistory(limit);
    return NextResponse.json({ history }, {
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to retrieve history' },
      { status: 500 }
    );
  }
}
