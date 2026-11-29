# Operations and incident review

Use protected main, reviewed ledger and BOM changes, disposable migration checks and release approval before staging or production deployment. Configure Caddy with SUPPLYSPHERE_DOMAIN and set COOKIE_SECURE=1. Keep PostgreSQL and FastAPI on the private network. Monitor health, request errors and reservation conflicts. Use separate staging credentials and an encrypted off-host backup with restore drills.

- **Stock mismatch**. Compare on-hand lot quantity with the sum of ledger deltas and compare reservations with allocatable quantity.
- **Work-order failure**. Check the BOM version, bin, and live stock. Repeat the release on a disposable database and confirm partial reservations roll back.
- **Incorrect BOM**. Check base units and version, then replay a known requirement against the test fixture before publishing a new version.
- **Supplier delay**. Compare expected date and receipt date. Recalculate available stock and reassess scheduled demand.
- **Duplicate receipt**. Replay the same reference and verify that the receipt returns the original lot. A different reference must return a conflict.
- **Production backlog**. Compare planned demand with available materials and the capacity assumptions. No live scheduling or queue tuning was measured.
