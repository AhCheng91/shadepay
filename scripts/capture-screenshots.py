#!/usr/bin/env python3
"""Visual + functional verification for the ShadePay web app.

Serves nothing itself: point it at a base URL (vite preview or GitHub Pages) and it
drives a headless Chromium over every tab, records console errors, checks for
horizontal overflow and saves screenshots for the README.

Usage: python3 scripts/capture-screenshots.py [base_url] [out_dir]
"""
import os
import sys
import time

from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:4173/shadepay/"
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "docs", "screenshots")
OUT = os.path.abspath(OUT)
os.makedirs(OUT, exist_ok=True)

logs = []


def attach(page):
    page.on("console", lambda m: logs.append(("console", m.type, m.text[:400])))
    page.on("pageerror", lambda e: logs.append(("pageerror", "error", str(e)[:400])))
    page.on("requestfailed", lambda r: logs.append(("requestfailed", "error", f"{r.url[:140]} {r.failure}")))


def overflow(page):
    return page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")


def click_tab(page, label):
    page.locator(".tab", has_text=label).first.click()
    page.wait_for_timeout(600)


with sync_playwright() as pw:
    browser = pw.chromium.launch(args=["--no-sandbox"])
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1)
    page = ctx.new_page()
    attach(page)

    page.goto(BASE, wait_until="networkidle")
    page.wait_for_selector("text=/Block #/", timeout=45000)
    page.wait_for_timeout(1800)

    print("title:", page.title())
    print("overflow(desktop):", overflow(page))

    page.screenshot(path=os.path.join(OUT, "01-hero.png"))

    # Sticky chrome would overlay element screenshots — make it static for the card captures.
    page.add_style_tag(content=".topbar,.tabs-wrap{position:static!important} .tabs-wrap{background:none!important}")

    cards = page.locator(".view-stack > .card")
    cards.nth(0).screenshot(path=os.path.join(OUT, "02-overview-live-state.png"))
    cards.nth(1).screenshot(path=os.path.join(OUT, "03-overview-encrypted-ledger.png"))
    # reveal the verified plaintexts for one capture
    page.get_by_role("button", name="Reveal verified values").click()
    page.wait_for_timeout(300)
    cards.nth(1).screenshot(path=os.path.join(OUT, "03b-overview-encrypted-ledger-revealed.png"))
    page.get_by_role("button", name="Hide verified values").click()
    cards.nth(2).screenshot(path=os.path.join(OUT, "04-overview-privacy-matrix.png"))
    cards.nth(3).screenshot(path=os.path.join(OUT, "05-overview-verified-receipts.png"))

    # ---- employer
    click_tab(page, "Employer")
    page.wait_for_selector("text=Period workspace", timeout=15000)
    page.wait_for_timeout(1200)
    page.locator(".view-stack").screenshot(path=os.path.join(OUT, "06-employer-console.png"))

    # ---- employee
    click_tab(page, "Employee")
    page.wait_for_selector("text=Your sealed payslip", timeout=15000)
    page.wait_for_timeout(1200)
    page.locator(".view-stack").screenshot(path=os.path.join(OUT, "07-employee-console.png"))

    # ---- verifier
    click_tab(page, "Verifier")
    page.wait_for_selector("text=On-chain proof registry", timeout=15000)
    page.wait_for_timeout(1500)
    page.locator(".view-stack").screenshot(path=os.path.join(OUT, "08-verifier-console.png"))

    # try a live public decrypt of the first two proof cards (read-only, no wallet)
    try:
        cards_p = page.locator(".proof-card")
        cards_p.nth(0).locator("button", has_text="Publicly decrypt").click()
        page.wait_for_selector(".proof-card-decrypted", timeout=90000)
        page.wait_for_timeout(400)
        print("public decrypt #1:", page.locator(".proof-card-decrypted").first.inner_text().replace("\n", " ")[:160])
        cards_p.nth(1).locator("button", has_text="Publicly decrypt").click()
        page.wait_for_function("document.querySelectorAll('.proof-card-decrypted').length >= 2", timeout=90000)
        page.wait_for_timeout(400)
        print("public decrypt #2:", page.locator(".proof-card-decrypted").nth(1).inner_text().replace("\n", " ")[:160])
        cards_p.nth(0).screenshot(path=os.path.join(OUT, "09-verifier-live-public-decrypt.png"))
    except Exception as e:  # noqa: BLE001
        print("public decrypt click failed:", str(e)[:300])

    # ---- auditor
    click_tab(page, "Auditor")
    page.wait_for_selector("text=The period total — and nothing else", timeout=15000)
    page.wait_for_timeout(1200)
    page.locator(".view-stack").screenshot(path=os.path.join(OUT, "10-auditor-console.png"))

    # ---- mobile pass
    mctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    mp = mctx.new_page()
    attach(mp)
    mp.goto(BASE, wait_until="networkidle")
    mp.wait_for_selector("text=/Block #/", timeout=45000)
    mp.wait_for_timeout(1500)
    print("overflow(mobile 390):", overflow(mp))
    mp.screenshot(path=os.path.join(OUT, "11-mobile-hero.png"))
    click_tab(mp, "Employer")
    mp.wait_for_timeout(1200)
    print("overflow(mobile employer):", overflow(mp))
    mp.screenshot(path=os.path.join(OUT, "12-mobile-employer.png"))

    browser.close()

errors = [l for l in logs if l[1] == "error"]
warnings = [l for l in logs if l[1] == "warning"]
print(f"\nconsole/page events: total={len(logs)} errors={len(errors)} warnings={len(warnings)}")
for l in logs[:80]:
    print("  ", l)
print("\nscreenshots saved to", OUT)
