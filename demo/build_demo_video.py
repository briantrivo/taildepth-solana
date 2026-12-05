import asyncio
import os
import subprocess
import sys
import time
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
SCREENSHOTS = ROOT / "screenshots"
AUDIO_DIR = ROOT / "demo" / "audio"
FRAMES_DIR = ROOT / "demo" / "frames"
OUTPUT_MP4 = ROOT / "demo" / "taildepth_demo_1080p.mp4"
PORT = 18799

SEGMENTS = [
    (
        "00_intro",
        "TailDepth Pro. Institutional Solana Long-Tail L P Backtester and Execution Depth Terminal, powered by live CoinGecko thirty-day pool O H L C V candles and Solana Mainnet-Beta."
    ),
    (
        "01_jup_clmm_backtest",
        "Most traders guess concentrated liquidity ranges blindly. TailDepth Pro pulls real thirty-day daily pool candles and reserve depth from CoinGecko Onchain, modeling exact day-by-day out-of-range fee shutoffs."
    ),
    (
        "02_bonk_stress_curve",
        "Switching to volatile long-tail memecoins like BONK reveals asymmetric price shock risk instantly across minus fifty percent to plus one hundred percent moves."
    ),
    (
        "03_wif_cross_dex_depth",
        "Across Meteora, Orca, and Raydium, traders compare real fee tiers, reserve turnover, and constant-product slippage curves from two hundred fifty to twenty-five thousand dollars before allocating size."
    ),
    (
        "04_tight_range_10k_size",
        "Direct Solana Mainnet-Beta R P C checks confirm whether mint and freeze authorities are permanently revoked, ensuring safe institutional capital allocation."
    ),
    (
        "05_closing",
        "Zero external npm dependencies, deterministic C L M M math, and open source code ready for Superteam Earn Trading and Financial Markets. Try TailDepth Pro live today."
    ),
]


async def render_title_card(page, out_path: Path, kicker: str, headline: str, sub: str):
    html = f"""
    <html><body style="margin:0;width:1920px;height:1080px;background:linear-gradient(135deg,#080d17 0%,#0f1f38 55%,#042f1c 100%);
      font-family:'Segoe UI',sans-serif;display:flex;align-items:center;justify-content:center;color:#f8fafc;">
      <div style="width:1360px;background:rgba(15,23,42,0.92);border:1px solid #1e293b;border-radius:28px;padding:74px;box-shadow:0 30px 70px rgba(0,0,0,0.45);">
        <div style="font-size:22px;font-weight:800;color:#10b981;letter-spacing:2px;text-transform:uppercase;">{kicker}</div>
        <div style="font-size:66px;font-weight:800;letter-spacing:-1.8px;line-height:1.12;margin:20px 0;">{headline}</div>
        <div style="font-size:29px;color:#94a3b8;line-height:1.45;">{sub}</div>
        <div style="margin-top:42px;display:inline-block;background:rgba(16,185,129,0.14);color:#10b981;border:1px solid rgba(16,185,129,0.4);padding:12px 24px;border-radius:999px;font-size:21px;font-weight:700;">
          Powered by CoinGecko 30d Pool OHLCV API &amp; Solana Mainnet-Beta
        </div>
      </div>
    </body></html>"""
    await page.set_viewport_size({"width": 1920, "height": 1080})
    await page.set_content(html)
    await page.screenshot(path=str(out_path))


async def capture_scenes():
    SCREENSHOTS.mkdir(parents=True, exist_ok=True)
    FRAMES_DIR.mkdir(parents=True, exist_ok=True)
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)

    env = os.environ.copy()
    env["PORT"] = str(PORT)
    server = subprocess.Popen(
        ["node", "src/server.mjs"],
        cwd=str(ROOT),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    try:
        for _ in range(30):
            try:
                import urllib.request
                with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/api/health", timeout=2) as r:
                    if r.status == 200:
                        break
            except Exception:
                time.sleep(0.3)

        async with async_playwright() as pw:
            browser = await pw.chromium.launch()
            page = await browser.new_page(viewport={"width": 1440, "height": 860})

            # Card 0
            await render_title_card(
                page,
                FRAMES_DIR / "00_intro.png",
                "SUPERTEAM LONG TAIL · TRADING & FINANCIAL MARKETS",
                "TailDepth Pro: Institutional Solana LP & Execution Terminal",
                "Exact 30-day CoinGecko Pool OHLCV CLMM Backtester, Stress Curve & Cross-DEX Slippage.",
            )

            await page.set_viewport_size({"width": 1440, "height": 860})
            await page.goto(f"http://127.0.0.1:{PORT}/", wait_until="networkidle")
            await page.wait_for_function("document.querySelector('#poolsBody tr td strong') !== null", timeout=25000)
            await asyncio.sleep(1.0)

            # Shot 1: JUP 30d CLMM Backtest
            s1 = SCREENSHOTS / "01_jup_clmm_backtest.png"
            await page.screenshot(path=str(s1))
            await page.screenshot(path=str(FRAMES_DIR / "01_jup_clmm_backtest.png"))

            # Shot 2: BONK + Stress Curve tab
            await page.click("button[data-mint='BONK']")
            await asyncio.sleep(2.2)
            await page.click("#tabStress")
            await asyncio.sleep(0.8)
            s2 = SCREENSHOTS / "02_bonk_stress_curve.png"
            await page.screenshot(path=str(s2))
            await page.screenshot(path=str(FRAMES_DIR / "02_bonk_stress_curve.png"))

            # Shot 3: WIF Cross-DEX Pools scrolled nicely
            await page.click("button[data-mint='WIF']")
            await asyncio.sleep(2.2)
            await page.click("#tabReplay")
            await page.evaluate("window.scrollTo(0, 320)")
            await asyncio.sleep(0.8)
            s3 = SCREENSHOTS / "03_wif_cross_dex_depth.png"
            await page.screenshot(path=str(s3))
            await page.screenshot(path=str(FRAMES_DIR / "03_wif_cross_dex_depth.png"))

            # Shot 4: Back to top with JUP, $10,000 deposit & Tight range
            await page.evaluate("window.scrollTo(0, 0)")
            await page.click("button[data-mint='JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN']")
            await asyncio.sleep(1.8)
            await page.evaluate("document.querySelectorAll('.param-box')[0].querySelectorAll('.chip')[2].click()")
            await page.evaluate("document.querySelectorAll('.param-box')[1].querySelectorAll('.chip')[0].click()")
            await asyncio.sleep(1.5)
            s4 = SCREENSHOTS / "04_tight_range_10k_size.png"
            await page.screenshot(path=str(s4))
            await page.screenshot(path=str(FRAMES_DIR / "04_tight_range_10k_size.png"))

            # Closing card
            await render_title_card(
                page,
                FRAMES_DIR / "05_closing.png",
                "QUANTITATIVE EXECUTION · VERIFIED BY MATH & RPC",
                "Ship Better Solana LP & Trade Execution",
                "Explore live at briantrivo.github.io/taildepth-solana · MIT Open Source.",
            )
            await browser.close()
    finally:
        server.terminate()
        server.wait(timeout=5)


async def synth_audio():
    for seg_id, text in SEGMENTS:
        out_mp3 = AUDIO_DIR / f"{seg_id}.mp3"
        cmd = [
            sys.executable, "-m", "edge_tts",
            "--voice", "en-US-AndrewNeural",
            "--rate=+4%",
            "--text", text,
            "--write-media", str(out_mp3),
        ]
        subprocess.run(cmd, check=True)


def render_mp4():
    seg_files = []
    for seg_id, _ in SEGMENTS:
        img = FRAMES_DIR / f"{seg_id}.png"
        mp3 = AUDIO_DIR / f"{seg_id}.mp3"
        seg_mp4 = FRAMES_DIR / f"{seg_id}.mp4"
        cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-loop", "1", "-i", str(img),
            "-i", str(mp3),
            "-vf", "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=#080d17,format=yuv420p",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-profile:v", "high", "-r", "30",
            "-video_track_timescale", "30000",
            "-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "192k",
            "-shortest",
            str(seg_mp4),
        ]
        subprocess.run(cmd, check=True)
        seg_files.append(seg_mp4)

    concat_list = FRAMES_DIR / "concat.txt"
    lines = [f"file '{p.as_posix()}'" for p in seg_files]
    concat_list.write_bytes(("\n".join(lines) + "\n").encode("utf-8"))

    cmd_concat = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "concat", "-safe", "0", "-i", str(concat_list),
        "-c", "copy", "-movflags", "+faststart",
        str(OUTPUT_MP4),
    ]
    subprocess.run(cmd_concat, check=True)


async def main():
    print("[1/3] Capturing TailDepth Pro live UI screenshots...")
    await capture_scenes()
    print("[2/3] Synthesizing AI narration...")
    await synth_audio()
    print("[3/3] Rendering 1080p MP4...")
    render_mp4()
    print(f"DONE: {OUTPUT_MP4}")


if __name__ == "__main__":
    asyncio.run(main())
