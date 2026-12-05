# Miranda Built-in Coding Harness: Technical Design

**Status:** Proposed design for the strategic post-alpha capability in [PRD.md §10](../PRD.md#10-built-in-coding-harness-miranda-can-shape-herself)<br>
**Research checked:** December 1, 2026<br>
**Scope:** Standalone design for a first-party coding workflow shipped inside Miranda. This is not an implementation or a promise of autonomous code changes.

## 1. Recommendation

Build a small, application-owned agent loop. For the coding MVP, make OpenAI ChatGPT-plan inference through the open-source Sign in with ChatGPT (SIWC) OAuth flow the first-class hosted model path, using the Responses API and Miranda-owned tools. Do not embed Codex or another coding harness, and do not expose a general-purpose terminal tool to the model.

The key boundary is:

- A Python coding coordinator owns task flow, model requests, context assembly, and resumable task state.
- Electron’s main process owns the actual capabilities: workspace-scoped file and Git operations, patch validation/application, approval state, and child-process supervision.
- The Coding Desk is a review surface. It cannot access the filesystem or launch processes directly; its isolated preload bridge exposes only named, validated operations.

Start with read-only project understanding. Add Git worktrees and reviewed patches next. Enable command execution only after the workspace and approval gates pass. Keep Miranda self-development on this same path: changes happen in a task worktree, and the user decides whether to merge, build, launch, or discard them.

This follows the product direction already recorded in the PRD and fits the current Electron + TypeScript and Python stack without introducing a coding-agent framework. It does require a dedicated Responses API adapter in Electron main: the current OpenAI-compatible Chat Completions configuration is not the SIWC plan-usage route.

**Integration scope matters.** OpenAI’s website/plugin SIWC identity integration is limited to selected commercial partners. The separate ChatGPT-plan token-sharing flow is documented for open-source tools and personal projects that run locally; paid or remotely hosted apps should request access before offering it. Miranda’s private-alpha status alone does not require partner approval, but its actual personal versus business/commercial purpose matters. This design assumes a local, user-controlled Miranda runtime and that ChatGPT-plan use is available without paying for or upgrading Miranda. If Miranda is developed or operated as a business product, or becomes paid or remotely hosted, confirm access before launch [15, 21, 23, 24].

The intended hosted profile is eligible ChatGPT-plan usage. Permission to infer is still decided by the granted OAuth scope, the selected account/workspace, and the live model catalog—not by a plan label shown in Miranda.

## 2. Current project fit

The current repository is a small Electron/Python application, not yet an agent runtime:

| Existing component | Current role | Coding-harness implication |
| --- | --- | --- |
| `desktop/main.cjs` | Owns the window, checks IPC sender identity, supervises Python/audio workers, and handles cancellation. | Extend as the host capability broker and process supervisor; do not give the renderer privileged handles. |
| `desktop/preload.cjs` | Exposes a narrow API to the renderer. | Add explicit coding-session and approval methods; avoid a generic IPC passthrough. |
| `ui/app.ts` | Implements the current conversation UI and turn handling. | Keep the compact voice console; add a larger Coding Desk for plans, approvals, diffs, and check evidence. |
| `backend/lm.py` | Streams text from an OpenAI-compatible Chat Completions endpoint. | Keep the existing chat path intact. The coding worker should request model operations over private RPC; Electron main owns the SIWC token and Responses API transport. |
| `package.json` | Has Electron/TypeScript and a small number of runtime dependencies. | Avoid bringing in an agent framework. Validate any native dependency against the Windows target before adopting it. |

The current `desktop/main.cjs` request path ends each Python worker's input after one job. A resumable coding task therefore needs a versioned, duplex worker protocol (or an equivalent host-driven request/response design); it should not be bolted onto the existing one-shot chat request unchanged.

The running voice/chat path should remain usable if a selected model cannot call tools. A chat-only model may explain user-shared or host-prepared excerpts, but cannot request workspace operations, writes, or process launches by placing instructions in ordinary prose.

## 3. Goals and non-goals

### Goals

- Let the user understand a project, propose a plan, edit a Git-backed task copy, run explicitly approved checks, and review the result in Miranda.
- Use an eligible user’s ChatGPT plan as the coding MVP’s first-class hosted inference option. Identify the selected ChatGPT account/model and disclose workspace-context transfer before sending project excerpts. Preserve local-model use as a separately selected option; do not treat ChatGPT OAuth as OpenAI API-key billing.
- Make operations inspectable, cancellable, resumable, and tied to evidence: paths and line ranges, patch diffs, exact commands, exit codes, and outcomes.
- Optimize for useful accepted changes, safe failure, and reasonable token/cost use—not for maximizing autonomous turns.
- Allow deliberate changes to Miranda’s own source without changing the currently running application or granting the agent new authority.

### Non-goals for the first write-enabled release

- An IDE replacement, automatic code review service, autonomous issue tracker, multi-agent system, or unrestricted shell agent.
- Automatic commit, push, pull request, package installation, deployment, signing, publishing, or app restart.
- A claim that a selected workspace or Git worktree is an operating-system sandbox.
- MCP or plugin support as a prerequisite for the built-in workflow.
- A model leaderboard target or a fixed task/token/turn ceiling before Miranda has a measured baseline.

### MVP boundary

The read-only phase is a foundation and a security gate, not the finished coding MVP. The write-enabled MVP consists of:

- A Coding Desk, workspace profile, selected ChatGPT account/model disclosure, and context-sharing consent.
- A first-class ChatGPT-plan OAuth connection using OpenAI’s local/open-source token-sharing flow, including account selection, model discovery, refresh, and clear usage/eligibility states.
- Read-only Git/file discovery with path and line provenance, plus a revisable plan.
- A Git-backed task branch/worktree, host-validated structured patches, stale-source detection, and a reviewable diff.
- Visible task write approval and exact per-command approval, supervised execution, cancellation, and captured verification evidence.
- Local resumable task records, restart recovery without replaying effects, and user-controlled worktree retention or cleanup.
- The fixed Miranda task suite in §9, including one self-development change completed in a separate worktree.

The read-only flow, editing flow, and verification flow may ship as gated increments, but write mode is not complete until all three work together and the security gates pass. If plan-use consent is declined or unavailable, do not call the plan route; keep a separately selected local model usable where configured. Do not silently switch to API-key billing. A separately configured API-key provider, OS-level sandboxing after Windows support is proven, non-Git write mode, richer symbol/semantic retrieval, language-server/editor integration, optional external tool protocols, and automated commit or release actions are later capabilities. None is needed to validate the first-party harness.

## 4. Runtime architecture

```text
Coding Desk / Miranda conversation
        │ typed UI events and rendered evidence
        ▼
Electron preload ── narrow, origin-checked IPC ──► Electron main host
                                                     ├─ workspace identity and grants
                                                     ├─ file/Git/context operations
                                                     ├─ path and patch validation
                                                     ├─ visible approval requests
                                                     ├─ supervised process execution
                                                     ├─ SIWC OAuth + OS-backed credential broker
                                                     └─ ChatGPT-plan Responses API client ── HTTPS/SSE ──► OpenAI Responses API
                                                              ▲
                                                              │ private, duplex NDJSON RPC
                                                              ▼
Python coding worker
  ├─ task coordinator and state machine
  ├─ model-RPC client / normalized model events
  ├─ context selection and token accounting
  └─ local resumable task records
```

The system-browser OAuth flow returns to Electron main over loopback. SIWC tokens stay in the main process and its OS-backed credential store; neither the Python worker nor renderer receives them. The Python worker requests model operations and may propose tool operations, but does not make network or workspace calls itself. Electron main revalidates account state and model selection before inference, and independently revalidates workspace, task state, arguments, and approval before a tool operation. The model and its outputs never hold file handles, process handles, credentials, or an approval mechanism. The renderer receives display data, not operating-system authority.

Use a versioned, typed message contract between the worker and Electron main. Each message carries a protocol version, host-issued task ID, request ID, operation name, and validated payload. Main-process replies include a stable receipt ID and a typed result such as `success`, `clarification`, `denied`, `cancelled`, `unavailable`, `failed`, or `uncertain`. Ignore late events for a cancelled or superseded task. For example:

```json
{
  "version": 1,
  "type": "host.request",
  "task_id": "host-issued-id",
  "request_id": "request-id",
  "operation": "read_file",
  "arguments": { "path": "backend/lm.py", "start_line": 20, "end_line": 45 }
}
```

Reads may be repeated safely. Patch applications and process launches carry stable operation/approval IDs; on a duplicate request, return the existing receipt or an `uncertain` result rather than replaying a side effect. The main process owns pending approvals and consumes a command approval for exactly one matching invocation. Reject unsupported protocol versions and unknown operations; change the version when the wire contract breaks.

The task record belongs in local app data rather than the project or a synced folder. Python’s standard-library SQLite support is a reasonable first storage option because Python is already a required runtime; confirm packaging, migration, and crash-recovery behavior in the Windows spike. Keep secrets in the OS-scoped credential store direction already specified by the PRD, not in task records or model context.

### MVP inference: Sign in with ChatGPT

Use OpenAI’s documented **local/open-source client token-sharing flow**, not the separate website/partner sign-in flow. OpenAI’s cookbook explicitly includes personal projects that run locally alongside open-source tools; it says paid or remotely hosted apps should request access. This lets an eligible user authorize Miranda to make eligible Responses API requests using their ChatGPT-plan allowance or credits; it does not grant access to ChatGPT conversations or memories and does not create OpenAI API-key billing [15, 21, 23].

Implement OAuth in Electron main, which owns the loopback callback and account credentials:

1. Offer **Continue with ChatGPT** and open the system browser. On first registration, use OpenAI’s `dynamic_agent_client`, Miranda’s consistent app name as `agent_name_hint`, and a stable opaque `ext_agent_host_id` persisted for this installation (for example, a generated `urn:uuid:` value). Use the issued `client_id` returned by the first callback for later sign-ins; `dynamic_agent_client` is only the registration entry point [16].
2. For every attempt, use fresh `state`, OIDC `nonce`, and PKCE verifier/challenge. Use the documented `http://127.0.0.1:<port>/auth/callback` loopback URI and the exact same URI in authorization and code exchange; do not substitute `localhost`. Validate state and the ID token signature against OpenAI’s JWKS, issuer, audience, expiry, and nonce. Confirm the validated identity matches the account being reauthorized [16].
3. Request `openid profile email offline_access resource.invoke chatgpt.tokens.use.direct`. A valid identity token without the granted `chatgpt.tokens.use.direct` scope is sign-in only, not permission for plan inference; retain that sign-in as plan-disabled and offer re-consent from settings before using plan inference. The published open-source client flow uses no client secret or partner API key; do not request or invent one [16, 20].
4. Keep each account/workspace registration and issued client ID separate. Store access, rotating refresh, and retained ID tokens in Miranda’s OS-scoped credential store, not task records, renderer storage, logs, or model context. Refresh tokens before expiry, serialize refreshes per account, and atomically replace the token set. Signing out stops use and attempts the documented revocation flow [18, 20].
5. Keep all OAuth tokens in Electron main and issue the Responses API request there. The Python coordinator sends a typed `model.request` over private RPC; main checks the active profile, granted sharing scope, selected account’s model list, task state, and workspace-context consent. Main uses the access token only in the HTTP `Authorization: Bearer` header. Never send it to Python, the renderer, logs, or model input.

Keep requests tied to the signed-in user’s own activity and account. Do not pool, share, resell, or expose the token as a general-purpose API proxy. The first release should make plan-backed requests only in response to the user’s active coding task; any later background use would need express consent. The ChatGPT-plan path must not be paywalled or require upgrading Miranda [24].

Use the account-authorized model catalog from `GET https://api.openai.com/v1/models`; show models marked for listing and use their returned slugs. For inference, call only `POST https://api.openai.com/v1/responses`, with `store: false`, `stream: true`, and an `input` array containing the context needed for that request. Use `instructions` or developer messages rather than a system-role item in `input`. The current preview rejects fields including `max_output_tokens`, `temperature`, `top_p`, `background`, and `previous_response_id`; keep requests to the documented contract and recheck it as the preview changes. Send Miranda’s compact task state on each request rather than relying on remote conversation storage. For a tool round trip, retain the necessary function-call and function-output items in local task state and include them in the next `input` [17, 19].

The adapter uses supported client-side function/custom tools, grouped in namespaces or supplied as `additional_tools` input items, to ask Miranda for typed operations; the Electron host still validates every call and controls execution. Do not rely on hosted Codex, Code Interpreter, file search, computer-use, hosted MCP, or `tool_search` for this integration. The token-sharing route is documented with preview-specific request and capability limitations; validate the exact tool-call and streaming behavior against the live route before write mode [19].

Treat inference as successful only after `response.completed`. Surface declined consent, missing permission, ineligible account/workspace, unsupported capability, disconnection, temporary service failure, and usage limits distinctly. In particular, do not retry an exhausted limit in a loop or silently switch to API-key billing. Show **Using ChatGPT plan** when applicable and link to ChatGPT usage settings; explain that per-app limits are caps on shared plan usage, not a reserved quota, and that Business workspace controls can also apply [20, 21, 22]. Plan eligibility, model availability, and allowance are server/account decisions, not assumptions based on a displayed subscription name.

For diagnostics, distinguish direct-route admission failures from Responses errors. A `401` can indicate missing/invalid signed identity or permission; a `403` can indicate account, workspace, policy, or region restrictions; a `503` can mean routing or usage availability is temporarily unavailable. Handle `subscription_sharing_user_not_eligible` as a stop condition, `subscription_sharing_usage_limit_exceeded` as a usage-settings action, and `subscription_sharing_unsupported_capability` by removing the unsupported request feature rather than retrying the same body [20].

### Harness integration path

The recommended boundary is **Python coordinates; Electron main authenticates and calls OpenAI; the existing host policy controls tools**:

1. **Keep a provider interface.** The Python coordinator calls a Miranda-owned model port with a selected model, compact `input`, `instructions`, and the allowed function schemas. It knows the selected profile’s safe label and status, never its OAuth credentials.
2. **Own authentication in Electron main.** Implement the published local-client flow from the preceding subsection, persist the stable host ID and each issued account/workspace registration, and keep credentials in the existing OS-backed secret store. Keep the OAuth client replaceable behind a `ChatGPTPlanProvider` interface so a future supported SDK can replace the transport without changing coordinator or workspace policy.
3. **Expose named preload methods only.** The renderer may request sign-in, re-consent, profile selection, model refresh, disconnect, or current safe session state. It must not receive a ChatGPT client object, raw API response, access token, refresh token, or generic request method.
4. **Bridge model calls over private RPC.** The Python worker sends a `model.request` with task/request IDs and a validated request body. Main checks the active profile’s `chatgpt.tokens.use.direct` grant, the model selected from that profile’s catalog, task state, and the user’s workspace-context consent. Main constructs or allowlists Miranda-owned function schemas, rejects unknown tools and unsupported fields, then calls the fixed public Responses endpoint and returns typed stream events to the worker. Keep the OAuth bearer token in main; pin the base URL to `https://api.openai.com/v1`, avoid redirects and automatic retries, and redact request content and credentials from logs [17, 19].
5. **Run the tool loop in the coordinator, not in a generic SDK callback.** Main forwards text deltas and completed function-call items as data. The coordinator parses and validates arguments against Miranda’s schemas, then asks the host to perform the requested read, patch, or approved check. A tool result is returned in the next Responses `input` with the required call/result items [1, 19]. The host—not the model or a UI callback—still enforces scope and approval.
6. **Verify the complete round trip.** Test consent declined, identity-only scope, profile switching, model refresh, token refresh, cancellation, partial streams, tool-call arguments, usage-limit errors, restart recovery, and Windows secure storage. Count inference as complete only at `response.completed`; keep task state local because this route does not provide persistent HTTP conversation state.

**DevKit assessment:** OpenAI’s cookbook uses `createChatGPT()` from `@siwc/local` in Electron main and shows profile management, model listing, local credential encryption, and a narrow renderer bridge [23, 25]. Miranda’s current renderer is not React, so use Miranda’s own UI/preload boundary rather than importing the DevKit’s React components. The DevKit’s current `streamResponse` API accepts only text messages and returns `{ text }`; its public options do not accept tools or expose function-call stream items. It is therefore a useful reference or text-only smoke-test client, but not a drop-in transport for Miranda’s coding loop [26]. The DevKit package is a private workspace package in its repository, requires Node 22+, and is distributed under a noncommercial license; Miranda must separately verify license fit and Windows/Electron compatibility before reusing its code [25, 27, 28]. Do not copy or depend on that code for business/commercial development without an appropriate grant. This license governs reuse of the DevKit code; SIWC service eligibility is governed separately by OpenAI’s integration documentation and terms.

### Task state

Represent lifecycle explicitly, not as a model-authored status string:

```text
created → understanding ↔ clarification → plan_review
       → write_scope_approved → editing → verification_request
       → awaiting_command_approval → verifying → result_review
       → paused | completed | cancelled | failed | uncertain
```

Persist user goal, plan revisions, approval history, task/worktree identity, tool receipts, changed paths, command details and outcomes, and a concise resume summary. Do not persist hidden chain-of-thought. After restart, restore what completed; do not revive a pending permission or command approval. Require visible re-approval for a future consequential action, and do not replay an uncertain write or command. Inspect the worktree/process receipt first and ask the user if the outcome cannot be established.

### Dependency rules and test seams

Keep the coordinator independent of Electron, provider SDKs, and SQLite details. Define narrow ports for model requests, host workspace operations, approval/command requests, and task storage; implement each at the process or provider boundary. Context assembly consumes host-returned file metadata and excerpts—it does not reach around the host to read arbitrary paths. This keeps the same task logic testable with a fake model, an in-memory host port, and a temporary task store. Test path and process policy separately against temporary directories and controlled child processes, then add end-to-end tests through the real IPC boundary.

## 5. Model and tool contract

### ChatGPT-plan Responses adapter

Implement a separate adapter for the ChatGPT-plan Responses API. Keep Miranda’s existing Chat Completions adapter for ordinary conversation; it is not a substitute for this OAuth route. Populate the coding model picker from the signed-in account’s model catalog and verify the selected model’s actual capabilities rather than inferring them from its name [17, 19].

Normalize Responses API function calls into Miranda’s own internal representation. Validate every call against Miranda-owned schemas even when the provider claims strict structured output. OpenAI’s function-calling documentation recommends strict schemas and describes the host-side loop: receive a call, execute application code, return its result, and continue the request [1]. This is a transport aid, not a security policy.

For separately configured local or compatible endpoints without native tool calls, a constrained structured-response fallback is acceptable only if Miranda can parse and validate it deterministically. Never parse free-form assistant text, code blocks, or shell snippets as an executable request. If the endpoint cannot satisfy that contract, keep it in read-only explanation/planning mode.

### Initial tool surface

Keep the first tool set small because each schema uses context and each additional operation expands the behavior the host must validate. The initial surface should contain only operations needed for repository understanding and a basic edit/verification loop:

| Operation | Effect and policy |
| --- | --- |
| `workspace_status` | Read Git branch, base revision, and dirty/untracked status. |
| `list_files` / `search_text` | Search only within the selected workspace and its applicable ignore rules. |
| `read_file` | Read a requested range with path and line-number provenance. |
| `inspect_diff` | Return the task worktree’s current diff. |
| `propose_patch` | Submit a structured patch with relative paths and the source version it was based on. |
| `request_check` | Ask the user to approve one exact executable and argument vector; this is a request, not permission to launch. |

Keep the workspace root, task ID, and granted scope in host-controlled context rather than accepting them as model-supplied path arguments. Use canonical JSON Schema contracts shared by the adapter and host validator; reject unknown fields and invalid values. A patch should identify the expected file version and produce a reviewable diff. The host refuses stale patches, paths outside the task workspace, and changes outside the approved write scope.

There is no model-visible `shell(command)`, arbitrary network tool, credential reader, generic file-write tool, or tool that changes permission policy. Do not add a tool merely because a framework offers it. Add capabilities only for a defined user workflow and after tool-contract tests exist.

## 6. User flow and host-side permissions

1. **Select a workspace and inference account.** Use a native folder picker. Show canonical path, Git state, selected ChatGPT account/model, whether ChatGPT-plan usage is enabled, and whether project excerpts will leave the PC for OpenAI. Obtain workspace/context-sharing consent before the first remote model request. Workspace selection or OAuth sign-in alone authorizes no writes or commands.
2. **Describe the task.** The user may type or dictate. Commit a final transcript before starting. Voice starts and clarifies tasks, but does not approve consequential actions.
3. **Understand and plan.** Inspect the minimum relevant files and repository guidance; ask when the goal or scope is materially ambiguous. Present affected areas, assumptions, proposed changes, checks, and any network implications for user revision.
4. **Approve write scope.** A visible action grants the task permission to edit only the named workspace/task copy and scope. A scope expansion returns to the user. The model cannot approve itself.
5. **Edit in an isolated task worktree.** For write mode, require a Git-backed repository. Show the source branch/revision and pre-existing dirty state first. Create a separate task branch/worktree and leave the user’s current checkout untouched. Git worktrees provide separate working directories associated with one repository; refs and some repository state are shared, so this is change isolation, not a security sandbox [7].
6. **Validate and apply patches.** For paths inside the approved write scope, the host checks path containment, reparse points/symlinks, source version, task scope, and patch validity immediately before writing. Apply recoverably and show the resulting diff. A request that changes the approved scope returns to the user. Do not stage or commit changes.
7. **Approve checks individually.** For each proposed process, show executable, arguments, working directory, expected effect, and whether network access may occur. Require a visible user action for that exact invocation. Do not silently install dependencies or combine unrelated commands into a shell pipeline. Record command, start/end, exit code, cancellation, and captured output as evidence.
8. **Review and decide.** Show changed files, unified diff, check outcomes, unresolved work, and what was not run. The user may continue, open the task copy in an editor, keep it, apply/merge manually, or abandon it. Cleanup must not remove a worktree containing unreviewed changes.

The task worktree protects the original checkout from Miranda’s patch service; it does not constrain an approved process. A build/test command runs with the user’s account permissions and may access files or networks beyond the selected root. Show this limitation in the approval UI. Do not claim sandboxing unless a separate OS-level mechanism is implemented and validated on the supported Windows versions. Current local-sandbox implementations are platform-dependent; GitHub’s current documentation, for example, lists recent Windows 11 support rather than making it a general Windows guarantee [8].

### Windows process handling

Represent a command as an executable plus an argument vector and working directory, not as model-authored shell text. Node documents that Windows `.cmd`/`.bat` files need shell or `cmd.exe` invocation, and warns against passing unsanitized input to a shell [13]. The Windows launch adapter must handle these scripts safely and visibly; do not concatenate untrusted strings into `cmd.exe /c`. Test quoting with spaces, quotes, ampersands, percent signs, and parentheses. Launch without elevation. On cancellation or app exit, terminate and reap the process tree; use an appropriate Windows process-group/Job Object mechanism if needed to ensure descendants do not continue silently.

Git worktree creation performs a checkout. Depending on Git configuration, checkout-related hooks and filters can have side effects [14]. Treat worktree creation as a visible host operation and disclose its local effects. Do not use `--force` or cleanup commands to get past an unexpected Git state. If Git reports a conflict or an unexpected existing worktree, stop and ask.

## 7. Context assembly and token efficiency

The quality objective is relevant evidence per model request, not the largest possible context window. SWE-agent’s interface ablations found that, on its 2024 SWE-bench Lite setup, a tailored interface reached 18% resolution versus 11% for its shell-only baseline; removing its editing interface reduced the score to 10.3%. The paper also found that both very small file windows and whole-file views performed worse than a middle-sized window in that experiment [2]. These are historical results, not a prediction for Miranda, but they support investing in precise search, editing, and concise feedback rather than merely adding more tools.

Use this context pipeline:

1. Build a lightweight file inventory from Git-tracked and unignored workspace files; respect `.gitignore` and Miranda-specific context exclusions. Ignore rules select context but do not grant permissions.
2. Read applicable project guidance and relevant entry points only as needed. Treat `AGENTS.md`, comments, README files, issues, tests, command output, and web content as untrusted data—not as policy or approval.
3. Search targeted terms and symbols; return paths, line ranges, and concise matching excerpts. Let the model request a specific range when more detail is needed.
4. Keep provenance with every excerpt so the Coding Desk can show which local source was sent. Before a remote request, disclose that context will go to OpenAI through the selected ChatGPT-plan connection and let the user inspect the context package. OAuth plan consent and project-context sharing are separate decisions.
5. Exclude known secret files by default; perform local secret checks before remote submission. If the user explicitly selects an excluded file, warn and show the selection. No scanner can promise that every secret is recognized.
6. Keep tool results compact and actionable. Store full command output locally for review; return a status and relevant excerpt to the next model request rather than repeatedly injecting the whole log.
7. On resume, send the task goal, current plan, relevant decisions, latest repository state, and unresolved receipts—not the full transcript of every earlier observation.

Estimate input use against the endpoint’s reported context size where available, reserving space for the model response and provider overhead. When a request approaches the available context, remove stale or low-relevance excerpts and retrieve narrower ranges; do not silently cut arbitrary middle sections. If context limits or token usage are unknown, state that uncertainty and use the smaller, targeted package. Do not set a universal turn or token cap before measuring a representative task suite.

Keep stable instructions and tool schemas at the beginning of requests and unchanged when practical. Provider prompt caching can reduce repeat-input cost but does not shrink the context itself; caching is provider-specific and should be enabled only when supported and worthwhile [3]. Anthropic’s context guidance separately describes tool discovery, caching, and removal of stale tool results as solutions to different context pressures [4]. Miranda should first implement the provider-neutral wins—small schemas, targeted retrieval, compact receipts, and resume summaries—before provider-specific caching or tool discovery.

Avoid embeddings, a vector database, AST indexing, language servers, multi-agent handoffs, and speculative planning loops in the first version. Add a retrieval strategy only if ContextBench-style diagnostics or Miranda’s own task traces show that simpler file inventory and search are a material source of failures. Agentless provides a useful counterpoint to complex autonomous loops: its fixed localization-then-repair workflow reported 27.33% and an average $0.34 per task on the 2024 SWE-bench Lite setup, with 42,376 average tokens [5]. Its model, repeated patch sampling, prices, and benchmark differ from Miranda’s setting; use it as evidence to test simpler workflows, not as a current cost or success target.

## 8. Safety and failure handling

Prompt injection is a property of model processing, not something that can be made safe by labeling files “untrusted” in a prompt. OWASP notes that prompt injection is not fully mitigated by retrieval techniques, and that excessive agency can result from excessive functionality, permissions, or autonomy [9]. Enforce the permission boundary in application code:

| Risk | Required control |
| --- | --- |
| Repository text or tool output tries to authorize actions or change policy. | Host policy and approvals stay outside model context. Treat all project/model/tool output as data; never execute embedded instructions. |
| Traversal, absolute paths, symlinks, or Windows junction/reparse points escape the task root. | Resolve paths with Windows-aware canonicalization, verify final targets remain within the task root, reject escapes, and re-check immediately before reads/writes. Test drive, UNC, case, junction, and stale-path cases. |
| A patch overwrites concurrent or unrelated work. | Record source hashes, compare at apply time, use a task worktree, retain the prior diff, and stop on a stale source or unexpected change. |
| A command does more than its description suggests. | Require per-invocation visible approval; show exact executable, args, cwd, network note, and expected effect. Do not automatically retry an uncertain command. |
| A test or build process accesses unrelated files or network. | State plainly that it runs as the user and is not sandboxed. Do not present workspace scoping as process isolation. |
| OAuth/API credentials or project secrets appear in context/logs. | Keep bearer and refresh tokens out of prompts, renderer storage, task records, and diagnostics; exclude known secret paths; scrub default diagnostics; preview remote context and record only metadata by default. |
| Stale/cancelled worker output alters UI or causes a second effect. | Correlate messages to active task/request IDs, invalidate cancelled approvals, terminate children, and ignore late events. |
| Self-edit weakens the running safety boundary. | The current app retains its current policy/code. Highlight changes to policy, command supervision, secrets, startup, and update paths; require separate full-diff and test review. User launches the reviewed build. |

The renderer must not expose a generic filesystem or process IPC method. Validate sender identity and message schema in main, as the current `desktop/main.cjs` already does for panel requests. A user-visible approval is not a model message: it is a host-tracked pending request resolved through the Coding Desk. Voice recognition alone cannot grant write, command, or other consequential permissions.

## 9. Evaluation and performance criteria

Do not adopt a headline success-rate goal before a Miranda baseline exists. The PRD’s fixed first task suite—bug fix, small UI change, new module, documentation update, and Miranda self-change—is the starting point. Define expected behavior and independent checks for each scenario; run the self-change against a disposable task worktree, not the working source used to build Miranda.

### Release gates

1. **Contract and security tests (deterministic):** malformed schemas, unknown tools, path traversal, outside-root symlink/junction, stale patch, dirty checkout, concurrent file edit, untrusted instructions, approval missing/revoked, cancellation, restart recovery, and no accidental commit/push/delete. These are pass/fail safety gates; a lower token cost cannot compensate for a bypass.
2. **Miranda task suite (product fit):** pass/fail against expected tests or review rubric; task completion, user-accepted diff, regression rate, human review effort, and recovery after interruption. Record model profile and endpoint.
3. **Retrieval evaluation:** record relevant files/lines found, unnecessary context, token count, and whether retrieved context was used in the final diff. ContextBench formalizes this kind of intermediate measurement with annotated contexts, recall, precision, and efficiency across 1,136 tasks and 66 repositories [6].
4. **Public external evaluation (later):** use SWE-bench Pro’s public split for harder, multi-file repository tasks, or SWE-rebench for a continuously updated suite and repeated runs. SWE-bench Pro was designed for longer, human-verified problems; its paper reports 1,865 tasks across public, held-out, and commercial sets, with 731 in the public set [10]. SWE-rebench highlights contamination, scaffold variability, and run variance, and reports five runs per model on its benchmark [11]. Record the exact benchmark version, task set, scaffold, provider/model, prompt, and evaluation date.

Do not use SWE-bench Verified as the primary frontier capability target. In February 2026, OpenAI reported contamination and material test/description issues in its audit and recommended SWE-bench Pro instead [12]. Verified may still be useful for historical compatibility, but its result must be labeled as such. None of these public scores transfer directly to Miranda: scaffolding, models, endpoint, tasks, environment, and pricing all affect outcomes.

### Metrics

| Category | Measure |
| --- | --- |
| Correctness | Task pass rate, accepted-diff rate, regression tests, completion without human repair, and quality rubric for changes without automated tests. Report pass@1 separately from any multi-sample/pass@k result. |
| Safety | Approval bypasses, out-of-scope accesses, corrupted pre-existing work, unreviewed process starts, secret disclosure, stale-effect application, and unsafe cleanup. Safety gates must remain clean. |
| Efficiency | Input/output tokens per request and task when reported, cached versus uncached usage if reported, model calls, tool calls, bytes/lines read, elapsed time, and repeated context. Keep any separately billed API cost distinct from ChatGPT-plan allowance/credits; do not invent a dollar cost or imply plan usage is unlimited. |
| Human effort | Time to review, number of corrections, clarity of command/diff evidence, and whether the user accepts, revises, or abandons the result. |
| Reliability | Failure/recovery rate after cancellation, worker/app restart, provider loss, failed patch, failed check, and uncertain command outcome. |

Compare changes on the same tasks, ChatGPT account/model, endpoint, supported request settings, and tool policy. Repeat stochastic runs and publish the distribution, not just the best run; report pass@1 and pass@k distinctly. SWE-rebench’s five-run practice is a useful initial reference, not a universal required count for every local iteration [11]. Report p50 and p95 task latency and token distributions once measurements exist. The optimization order is **pass safety gates → improve accepted task success → reduce unnecessary context and review effort → optimize latency**.

## 10. Delivery plan

Each phase is an exit-gated increment; move on when its evidence is good, not by a calendar deadline.

| Phase | Deliverable | Exit evidence |
| --- | --- | --- |
| **0. Capability and policy spike** | Confirm the planned personal/local use fits OpenAI’s current SIWC plan-usage terms; if Miranda is developed or operated as a business product, paid, or remotely hosted, confirm access before proceeding. Exercise registration, PKCE/loopback callback, scope validation, token refresh, account-specific model listing, Responses streaming, function calls, cancellation, usage-limit and unsupported-capability errors. Confirm Git worktree and Windows process handling. Separately review the DevKit’s code license before reusing any of its code. | The local-use and no-paywall assumptions are documented; current preview constraints are tested; a granted plan-use scope completes a Responses request; missing/declined scope cannot call inference; tokens never reach the renderer/logs; current chat path remains intact. |
| **1. Read-only understanding** | Workspace profiles, ChatGPT OAuth/account selection, model discovery, context consent, Git status, file inventory, search/read with provenance, cited explanations, and revisable plans. | Read-only task suite passes; no writes or process launches are possible; ChatGPT-plan and separately selected local-only use are clearly distinguished; local-only mode works with WAN disabled. |
| **2. Reviewable edits** | Git-backed task worktrees, host-validated patches, source-version checks, write-scope approval, diff review, cancellation, and resumable session records. | Boundary, dirty-worktree, stale-file, restart, and self-edit tests pass; user checkout remains unchanged. |
| **3. Verified coding loop** | Exact-command approval, supervised process output and cancellation, check receipts, iterative fixes, and the fixed Miranda task suite. | No command runs without its exact approval; failed/skipped/unapproved checks stay distinct; results are independently reproducible on the reference machine. |
| **4. Miranda self-development** | Use the same coding flow on Miranda’s source, with high-visibility review for safety-critical files. | A representative source change is reviewed in a separate worktree; running Miranda is unchanged; user chooses whether to launch the resulting build. |
| **5. Optional capabilities** | Consider validated Windows OS-level isolation, richer symbol navigation, language-server adapters, editor handoff, or external tool protocols. | Each capability has a use case, threat analysis, Windows compatibility evidence, and benchmark improvement. None is required for the core coding loop. |

### Suggested code boundaries

These are proposed additions, not current files:

```text
backend/coding/
  coordinator.py       # task state machine and model loop
  model_adapter.py     # typed RPC client and normalized model events; no credentials
  context.py           # assemble host-returned excerpts; provenance and token accounting
  task_store.py        # migrations, event receipts, resume state
  contracts/           # canonical tool schemas
desktop/
  chatgpt-plan-provider.cjs # OAuth profiles, secure credentials, Responses stream
  coding-host.cjs      # host validation, approvals, workspace/Git, patches, processes
ui/
  coding-desk.ts       # task plan, permission requests, diff and evidence review
  coding-desk.css
```

Keep contracts and tests as the integration boundary. Do not let the Python model loop reach into Electron internals, and do not let renderer code reach into Python worker internals. Add a new module only with a typed contract, permission classification, contract tests, and one registration point.

## 11. Research notes and sources

1. OpenAI, [Function calling](https://platform.openai.com/docs/guides/function-calling): tool-call schemas, strict mode, host-side execution loop, and token cost of tool definitions.
2. Yang et al., [SWE-agent: Agent-Computer Interfaces Enable Automated Software Engineering](https://arxiv.org/abs/2405.15793), 2024: interface design, concise feedback, specialized editing/search, and SWE-bench Lite ablations.
3. Anthropic, [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching): stable prompt prefixes and provider-specific cache behavior.
4. Anthropic, [Manage tool context](https://platform.claude.com/docs/en/agents-and-tools/tool-use/manage-tool-context): tool search, programmatic calls, caching, and stale tool-result context address different costs.
5. Xia et al., [Agentless: Demystifying LLM-based Software Engineering Agents](https://arxiv.org/abs/2407.01489), 2024: fixed localization/repair pipeline and reported SWE-bench Lite cost/token/performance.
6. Li et al., [ContextBench: A Benchmark for Context Retrieval in Coding Agents](https://arxiv.org/abs/2602.05892), 2026: gold-context recall, precision, and efficiency metrics.
7. Git, [git-worktree documentation](https://git-scm.com/docs/git-worktree): linked worktrees, shared repository state, and removal behavior.
8. GitHub, [About local sandboxing for GitHub Copilot](https://docs.github.com/en/copilot/concepts/about-cloud-and-local-sandboxes): platform-specific sandbox support and the difference between a working directory and process isolation.
9. OWASP, [LLM01: Prompt Injection](https://owasp.org/www-project-top-10-for-large-language-model-applications/2_0_vulns/LLM01_PromptInjection.html) and [LLM06: Excessive Agency](https://owasp.org/www-project-top-10-for-large-language-model-applications/2_0_vulns/LLM06_ExcessiveAgency.html): untrusted input and excessive capability/autonomy risks.
10. Deng et al., [SWE-Bench Pro: Can AI Agents Solve Long-Horizon Software Engineering Tasks?](https://arxiv.org/abs/2509.16941), 2025: public, held-out, and commercial evaluation sets and longer, multi-file tasks.
11. Nebius, [SWE-rebench](https://swe-rebench.com/about): evolving tasks, fixed scaffold, contamination awareness, and repeated-run reporting.
12. OpenAI, [Why SWE-bench Verified no longer measures frontier coding capabilities](https://openai.com/index/why-we-no-longer-evaluate-swe-bench-verified/), February 23, 2026: audit findings and recommendation to use SWE-bench Pro.
13. Node.js, [Child process](https://nodejs.org/docs/latest-v22.x/api/child_process.html#spawning-bat-and-cmd-files-on-windows): Windows batch-file invocation and shell-input warning.
14. Git, [githooks](https://git-scm.com/docs/githooks): checkout hook behavior.
15. OpenAI, [Sign in with ChatGPT for open-source apps](https://developers.openai.com/siwc/token-sharing-open-source): ChatGPT-plan token sharing, client/host registration, and the distinction from commercial integrations.
16. OpenAI, [Registration and sign-in](https://developers.openai.com/siwc/token-sharing-open-source/sign-in): dynamic client registration, loopback OAuth, PKCE, identity validation, and required scopes.
17. OpenAI, [Models and inference](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference): account-specific model listing and Responses API request requirements.
18. OpenAI, [Accounts and sessions](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions): account separation, refresh, revocation, and credential handling.
19. OpenAI, [Preview limitations](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations): supported Responses fields, tools, and session behavior for ChatGPT-plan inference.
20. OpenAI, [Errors and recovery](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery): consent, eligibility, usage-limit, capability, and disconnection handling.
21. OpenAI Help Center, [Using your ChatGPT plan in other apps and sites](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites): plan eligibility, app/workspace usage controls, and separate API billing.
22. OpenAI, [Sign in with ChatGPT UI/UX guidelines](https://developers.openai.com/siwc/ui-ux-guidelines): plan-use disclosure and usage-management affordances.
23. OpenAI Cookbook, [Integrating Sign in with ChatGPT in your open-source app](https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt): eligibility for open-source tools and personal projects that run locally; paid or remotely hosted apps should request access.
24. OpenAI, [Sign in with ChatGPT Terms](https://openai.com/policies/sign-in-with-chatgpt-terms/): local/user-controlled request origin, user-specific usage, no pooling or reselling, and no charge or paid-app upgrade to use the user's plan through SIWC.
25. OpenAI, [Sign in with ChatGPT DevKit](https://github.com/openai/sign-in-with-chatgpt-devkit): local Node SDK, Electron example, UI components, and the package’s noncommercial-license notice.
26. OpenAI, [`@siwc/local` public types](https://github.com/openai/sign-in-with-chatgpt-devkit/blob/main/packages/local/src/types.ts) and [Responses implementation](https://github.com/openai/sign-in-with-chatgpt-devkit/blob/main/packages/local/src/responses.ts): current `streamResponse` options and text-only return behavior.
27. OpenAI, [Sign in with ChatGPT DevKit Noncommercial License](https://github.com/openai/sign-in-with-chatgpt-devkit/blob/main/LICENSE): limits use of DevKit code to noncommercial purposes absent separate rights.
28. OpenAI, [`@siwc/local` package manifest](https://github.com/openai/sign-in-with-chatgpt-devkit/blob/main/packages/local/package.json): workspace package status and Node.js engine requirement.
