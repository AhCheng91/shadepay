#!/usr/bin/env python3
"""Read-only fallback checks: what happens when a visitor without a wallet presses wallet actions."""
import sys
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:4173/shadepay/"
logs = []

with sync_playwright() as pw:
    b = pw.chromium.launch(args=["--no-sandbox"])
    page = b.new_context(viewport={"width": 1440, "height": 900}).new_page()
    page.on("console", lambda m: logs.append((m.type, m.text[:200])))
    page.on("pageerror", lambda e: logs.append(("pageerror", str(e)[:200])))

    page.goto(BASE + "#employee", wait_until="networkidle")
    page.wait_for_selector("text=Your sealed payslip", timeout=30000)
    dec_btn = page.get_by_role("button", name="Decrypt my salary")
    print("employee decrypt disabled without wallet:", dec_btn.is_disabled())
    claim_btn = page.get_by_role("button", name="Already paid")
    print("employee claim (already paid) disabled:", claim_btn.is_disabled())

    page.locator(".tab", has_text="Employer").first.click()
    page.wait_for_selector("text=Period workspace", timeout=15000)
    page.wait_for_timeout(800)
    emp_dec = page.get_by_role("button", name="Decrypt period totals as employer")
    print("employer decrypt disabled without wallet:", emp_dec.is_disabled())

    # invalid period -> warning notice
    period_input = page.locator("input[placeholder='202701']").first
    period_input.fill("")
    page.wait_for_timeout(600)
    print("bad period:", page.locator(".notice-warn").first.inner_text().replace("\n", " ")[:120])
    period_input.fill("202701")
    page.wait_for_timeout(600)

    page.locator(".tab", has_text="Verifier").first.click()
    page.wait_for_selector("text=On-chain proof registry", timeout=15000)
    page.wait_for_timeout(800)
    page.get_by_role("button", name="Request proof").click()
    page.wait_for_selector(".notice-error", timeout=5000)
    print("verifier  :", page.locator(".notice-error").first.inner_text().replace("\n", " ")[:170])

    page.locator(".tab", has_text="Auditor").first.click()
    page.wait_for_selector("text=The period total — and nothing else", timeout=15000)
    page.wait_for_timeout(800)
    page.get_by_role("button", name="Attempt decryption").click()
    page.wait_for_selector(".notice-error", timeout=5000)
    print("auditor   :", page.locator(".notice-error").first.inner_text().replace("\n", " ")[:170])

    # deep link directly
    page2 = b.new_context(viewport={"width": 1440, "height": 900}).new_page()
    page2.goto(BASE + "#auditor", wait_until="networkidle")
    page2.wait_for_selector("text=The period total — and nothing else", timeout=30000)
    print("deep link #auditor: OK, active tab =", page2.locator(".tab.is-active .tab-label").inner_text())

    b.close()

errs = [l for l in logs if l[0] in ("error", "pageerror")]
print("console errors:", len(errs), errs[:5])
