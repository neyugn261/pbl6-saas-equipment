# Technician guide

For REPAIR and WARRANTY, record the on-site diagnosis and obtain signed approval before chargeable work. Follow [the on-site workflow](../decisions/0034-onsite-service.md).

## Work your assigned jobs

1. Open **Lệnh công việc** (`/app/work-orders`) and select a WO assigned to you.
   A Work Order ID alone does not grant access; assignment and tenant scope are
   checked by the service.
2. Use the transition controls shown by the server: accept/reject, travel,
   start, hold/resume, or complete. Only valid `allowedActions` are displayed.
3. Before completion, enter the problem description, solution, result, and
   customer-facing summary. Submit the report with the completion action.
4. After accepting a job, upload JPEG, PNG or PDF evidence under **Ảnh hiện trường và tệp công việc** on the web or **Tệp** on mobile. Choose **Chỉ nội bộ** (the default) for internal notes or **Nội bộ và khách hàng** for files the customer may see and download immediately. Check the file name and image for private information first. No manager approval is required. Report files can be attached separately after completion.
5. If an action returns 409, refresh the WO and use the new available actions.
   Do not repeat a transition based on a stale screen. A network timeout is not
   proof that the action failed; reload the WO and report before retrying.

Do not add customer personal data, credentials, or internal-only investigation
notes to the customer-facing report summary. The customer portal exposes only
the service result and attachments published through the approved projection.
