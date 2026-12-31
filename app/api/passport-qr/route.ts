import QRCode from "qrcode";
import { NextRequest } from "next/server";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const token=request.nextUrl.searchParams.get("token")??"";
  if(!/^[a-f0-9]{64}$/i.test(token)) return new Response("Invalid token",{status:400});
  const origin=process.env.NEXT_PUBLIC_SITE_URL;
  if(!origin) return new Response("Site URL is not configured",{status:503});
  const scanUrl=new URL(`/partner/scan/${token}`,origin).toString();
  const png=await QRCode.toBuffer(scanUrl,{type:"png",width:320,margin:2,errorCorrectionLevel:"M"});
  return new Response(new Uint8Array(png),{headers:{"Content-Type":"image/png","Cache-Control":"no-store, max-age=0","X-Content-Type-Options":"nosniff"}});
}
