import { NextResponse } from 'next/server';
import { createRoom } from '@/lib/roomStore';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { name?: string; voiceEnabled?: boolean };
    const hostName = typeof body.name === 'string' ? body.name : 'مسافر';
    const voiceEnabled = body.voiceEnabled !== false;
    const result = createRoom(hostName, voiceEnabled);
    return NextResponse.json(result, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'تعذّر إنشاء الغرفة' }, { status: 400 });
  }
}
