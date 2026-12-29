# Skills register

Checked 2026-12-29. Everything is installed at user scope, so it is available in all your projects.
"Copied" means the skill folder was placed in `~/.claude/skills` at the commit shown, and it will not update itself.

## Installed for TrustLens

| Skill | Source | Licence | How | Use it for |
|---|---|---|---|---|
| ui-ux-pro-max | nextlevelbuilder/ui-ux-pro-max-skill @ c5bf3c9 | MIT | Copied, tests removed | Accessibility, interaction, chart and layout rules |
| frontend-design | anthropics/claude-plugins-official | Apache-2.0 | Plugin | Visual direction before a screen is built |
| impeccable | pbakaus/impeccable @ 627cccb | Apache-2.0 | Copied, launcher and hooks removed | Critique and polish of rendered screens |
| unslop | heydamir/unslop | CC-BY-4.0 | Plugin | Final visual pass on every screen |
| angular-developer | angular/skills @ fc1b99a (official) | MIT | Copied | All Angular work |
| fastapi | fastapi/fastapi @ 3c09ba2 (official) | MIT | Copied | API, dependencies, Pydantic, streaming |
| astral (uv, ruff, ty) | astral-sh/agent-plugins (official) | MIT or Apache-2.0 | Plugin | Python packaging, linting, types |
| langchain-build-agent | langchain-ai/langchain-skills @ 87f84f4 (official) | MIT | Copied | LangGraph API lookups |
| sharp-edges | trailofbits/skills | CC-BY-SA-4.0 | Plugin | Reviewing our own APIs and config for misuse |
| fp-check | trailofbits/skills @ c8b8821 | CC-BY-SA-4.0 | Copied, Stop hook and agents left out | Verification Agent design, Phase C review |
| ai-security-skills (7) | OWASP/secure-agent-playbook | CC-BY-4.0 | Plugin | Agent threat model, prompt-injection tests |
| code-unslop | boudra/unslop @ 662ece8 | MIT | Copied, renamed from `unslop` | Code clean-up at the end of each phase |

Already present and reused: code-review, simplify, security-review, developmentskill, dataviz.

## Deviations made for safety

- **Impeccable.** Its plugin runs a launcher at session start and after every edit, in every project. The launcher downloads a native binary (checksum-verified) and runs it. Only the written guidance is installed. The skill has a documented fallback for a missing launcher.
- **fp-check.** Its plugin adds a Stop hook that matches every turn in every project. Only the skill is installed.
- **code-unslop.** Renamed because two different skills are both called `unslop`.

## Conflicts and how they are settled

- langchain-build-agent recommends Deep Agents by default. TrustLens uses LangGraph directly, because the brief names it and because Deep Agents adds filesystem tools that agents reading hostile code should not have.
- ui-ux-pro-max suggested a slate and green FAQ landing page for this product. Its visual direction is not used. Its rules are.
- Order for UI work: frontend-design, then build, then impeccable, then unslop.

## Considered and not installed

| Candidate | Reason |
|---|---|
| Trail of Bits static-analysis, insecure-defaults | Overlap with the built-in security-review; can be added later |
| OWASP code-security-skills | Overlaps with sharp-edges and security-review |
| Rest of ui-ux-pro-max plugin (slides, banners, brand) | Not relevant |
| Rest of langchain-skills | Mostly LangSmith, a proprietary hosted service |
| Community FastAPI/SQLAlchemy skills | No licence, or fewer than 10 stars. Official SQLAlchemy and Alembic docs are used instead |
