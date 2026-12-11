import { useEffect, useRef, useState } from "react";
import { HtmlFrame, type HtmlFrameHandle } from "@getpaseo/plugin/client/ui";
import { useRpc } from "@getpaseo/plugin/client";
import { Text, View } from "react-native";
import { type ArtifactVersion, kindOf, MEDIA_LIMIT, mediaRpc } from "../shared/artifacts";

// Only static player markup enters the isolated frame. Media arrives over its message bridge.
const mimeTypes: Record<string, string> = {
  mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm",
  mkv: "video/x-matroska", avi: "video/x-msvideo", mp3: "audio/mpeg", m4a: "audio/mp4",
  aac: "audio/aac", wav: "audio/wav", flac: "audio/flac", ogg: "audio/ogg", opus: "audio/ogg",
};
function playerHtml(tag: "video" | "audio", mime: string) {
  return `<style>*{box-sizing:border-box}body{margin:0;background:#151719;color:white;font:14px system-ui}
  main{height:100vh;display:grid;place-items:center}video,audio{width:100%;max-height:100vh}
  button{padding:9px 18px;border:0;border-radius:6px;cursor:pointer}</style>
  <main><button>Load ${tag}</button></main><script>
  const main=document.querySelector('main'), button=document.querySelector('button'), parts=[];
  const player=document.createElement('${tag}');
  if(!player.canPlayType('${mime}')) main.textContent='Use Open to play this format.';
  button.onclick=()=>{main.textContent='Loading…'; parent.postMessage({offset:0},'*')};
  addEventListener('message', e=>{
    const d=e.data;if(!d || typeof d.bytes!=='string')return;
    parts.push(Uint8Array.from(atob(d.bytes),c=>c.charCodeAt(0)));
    if(!d.done){parent.postMessage({offset:d.next},'*');return}
    player.controls=true;player.playsInline=true;
    player.onerror=()=>{main.textContent='Use Open to play this codec.'};
    player.src=URL.createObjectURL(new Blob(parts,{type:'${mime}'}));parts.length=0;
    main.replaceChildren(player);player.play().catch(()=>{});
  });</script>`;
}
export function MediaPlayer({ id, version, color }: { id: string; version: ArtifactVersion; color: string }) {
  const request = useRpc(mediaRpc);
  const frame = useRef<HtmlFrameHandle>(null);
  const expected = useRef(0);
  const [error, setError] = useState("");
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const kind = kindOf(version.path) === "audio" ? "audio" : "video";
  const mime = mimeTypes[version.path.split(".").at(-1)!.toLowerCase()];
  if (!mime || !version.size || version.size > MEDIA_LIMIT)
    return <Text style={{ color }}>Use Open to play this file. Inline playback supports files up to 96 MiB.</Text>;
  if (error) return <Text style={{ color }}>{error} Use Open to play this file.</Text>;
  return <View style={{ height: kind === "audio" ? 80 : 320, overflow: "hidden", borderRadius: 8 }}>
    <HtmlFrame html={playerHtml(kind, mime)} fill onError={e => setError(e.message)} ref={frame}
      onMessage={async message => {
        if (!message || typeof message !== "object" || !("offset" in message) || message.offset !== expected.current || expected.current < 0) return;
        const offset = expected.current;
        expected.current = -1;
        try {
          const chunk = await request({ id, n: version.n, offset });
          if (!alive.current) return;
          expected.current = chunk.done ? -1 : chunk.next;
          frame.current?.postMessage(chunk);
        } catch (e) { if (alive.current) setError(String(e)); }
      }} />
  </View>;
}
