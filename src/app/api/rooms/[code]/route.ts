import { NextResponse } from 'next/server';
import { getRoom, getRoomPlayerView } from '@/lib/roomStore';

export async function GET(
  req: Request,
  context: { params: Promise<{ code: string }> },
) {
  const { code } = await context.params;
  const room = getRoom(code);
  if (!room) {
    return NextResponse.json({ error: 'الغرفة غير موجودة' }, { status: 404 });
  }
  const url = new URL(req.url);
  const playerId = url.searchParams.get('playerId');
  const view = playerId ? getRoomPlayerView(code, playerId) : null;
  return NextResponse.json({ room, view });
}
