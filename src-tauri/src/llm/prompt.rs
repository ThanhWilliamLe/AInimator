use crate::models::{AnimationClip, SessionHistory, Skeleton, StyleProfile};

use super::backend::RequestType;
use super::token::estimate_tokens;

// ---------------------------------------------------------------------------
// Assembly context — everything the assembler needs to build a prompt
// ---------------------------------------------------------------------------

/// Input data for prompt assembly. Caller populates only what's available.
#[derive(Debug, Clone)]
pub struct PromptContext {
    pub request_type: RequestType,
    pub user_message: String,
    pub skeleton: Option<Skeleton>,
    pub style_profile: Option<StyleProfile>,
    /// Current clip data (required for tweak, source clip for vary).
    pub current_clip: Option<AnimationClip>,
    /// Optional cross-reference clip for tweak/vary.
    pub referenced_clip: Option<AnimationClip>,
    /// Session history for the clip thread.
    pub session_history: Option<SessionHistory>,
    /// All reference clips for analyze-context (max 5).
    pub analysis_clips: Vec<AnimationClip>,
    /// Correction string for analyze-context re-runs.
    pub correction: Option<String>,
    /// Backend context budget (available prompt tokens).
    pub budget: usize,
}

/// Assembled prompt with metadata.
#[derive(Debug, Clone)]
pub struct AssembledPrompt {
    /// Full combined prompt (all layers concatenated). Used by CLI backends.
    pub text: String,
    /// L1 system prompt, separated for API backends that support prompt caching.
    /// API backends can send this as the `system` parameter to enable caching
    /// (e.g., Anthropic prompt caching), since L1 is identical across requests.
    pub system_prompt: String,
    /// User-facing prompt (L2-L6 concatenated). API backends send this as the
    /// user message alongside the separate system prompt.
    pub user_prompt: String,
    pub estimated_tokens: usize,
    /// Which layers were included/trimmed.
    pub layer_report: LayerReport,
}

#[derive(Debug, Clone, Default)]
pub struct LayerReport {
    pub l1_tokens: usize,
    pub l2_tokens: usize,
    pub l2_degraded: bool,
    pub l3_included: bool,
    pub l3_tokens: usize,
    pub l4_tokens: usize,
    pub l4b_included: bool,
    pub l4b_tokens: usize,
    pub l5_tokens: usize,
    pub l5_turns_included: usize,
    pub l6_tokens: usize,
    pub total_tokens: usize,
    pub trimming_applied: Vec<String>,
}

// ---------------------------------------------------------------------------
// L1: System prompt (fixed, always included)
// ---------------------------------------------------------------------------

fn render_l1(request_type: &RequestType) -> String {
    let mut prompt = String::with_capacity(4000);

    prompt.push_str("You are an animation generation assistant for Unity. ");
    prompt.push_str("You produce animation data as JSON conforming to one of these schemas:\n\n");

    // Schema: clip-v1
    prompt.push_str("## ai-animator-clip-v1 (full clip)\n");
    prompt.push_str("Example (15-bone walk cycle excerpt):\n```json\n");
    prompt.push_str(r#"{
  "schema": "ai-animator-clip-v1",
  "id": "c_k7x2m",
  "name": "walk-confident",
  "duration": 1.0,
  "fps": 30,
  "loop": true,
  "rotationOrder": "ZXY",
  "curves": [
    {
      "bonePath": "Hips",
      "property": "position",
      "axis": "y",
      "keyframes": [
        { "t": 0.0, "v": 0.95, "ti": 0.0, "to": 0.0 },
        { "t": 0.5, "v": 0.97, "ti": 0.0, "to": 0.0 },
        { "t": 1.0, "v": 0.95, "ti": 0.0, "to": 0.0 }
      ]
    },
    {
      "bonePath": "Hips/Spine/Chest/LeftShoulder/LeftUpperArm",
      "property": "rotation",
      "axis": "z",
      "keyframes": [
        { "t": 0.0, "v": -10.0, "ti": 0.0, "to": 2.5 },
        { "t": 0.5, "v": 10.0, "ti": 2.5, "to": -2.5 },
        { "t": 1.0, "v": -10.0, "ti": -2.5, "to": 0.0 }
      ]
    }
  ],
  "events": [
    { "t": 0.25, "name": "PlayFootstep", "intParam": 0, "floatParam": 0.0, "stringParam": "" }
  ],
  "metadata": {
    "description": "Confident walk cycle with subtle arm swing",
    "createdBy": "generate",
    "createdAt": "2026-03-20T14:30:00Z"
  }
}
"#);
    prompt.push_str("```\n\n");

    // Schema: patch-v1
    prompt.push_str("## ai-animator-patch-v1 (partial update)\n");
    prompt.push_str("Example (modify 1 curve):\n```json\n");
    prompt.push_str(r#"{
  "schema": "ai-animator-patch-v1",
  "targetClip": "c_k7x2m",
  "curves": [
    {
      "bonePath": "Hips/Spine/Chest/LeftShoulder/LeftUpperArm",
      "property": "rotation",
      "axis": "z",
      "keyframes": [
        { "t": 0.0, "v": -5.0, "ti": 0.0, "to": 1.25 },
        { "t": 0.5, "v": 5.0, "ti": 1.25, "to": -1.25 },
        { "t": 1.0, "v": -5.0, "ti": -1.25, "to": 0.0 }
      ]
    }
  ],
  "metadata": {
    "description": "Reduced arm swing by 50%",
    "createdBy": "tweak",
    "createdAt": "2026-03-20T14:35:00Z"
  }
}
"#);
    prompt.push_str("```\n\n");

    // Style schema (for analyze-context)
    prompt.push_str("## ai-animator-style-v1 (style analysis)\n");
    prompt.push_str("Example:\n```json\n");
    prompt.push_str(r#"{
  "schema": "ai-animator-style-v1",
  "summary": "Quick transitions, grounded movement, minimal vertical bounce",
  "tags": ["snappy timing", "grounded", "minimal overshoot"],
  "metrics": {
    "avgTransitionSpeed": "fast",
    "verticalBounce": "minimal"
  }
}
"#);
    prompt.push_str("```\n\n");

    // Tangent guidance
    prompt.push_str("## Tangent Reference\n");
    prompt.push_str("| Motion feel | ti | to | When to use |\n");
    prompt.push_str("|---|---|---|---|\n");
    prompt.push_str("| Smooth ease | 0 | 0 | Natural decel/accel. Default for organic motion. |\n");
    prompt.push_str("| Linear | slope | slope | Mechanical, constant-speed. slope=(next_v-v)/(next_t-t) |\n");
    prompt.push_str("| Step (hold then jump) | any | 1e10 | Value holds, then snaps. |\n");
    prompt.push_str("| Ease-in, linear-out | 0 | slope | Soft arrival, crisp departure. |\n");
    prompt.push_str("| Linear-in, ease-out | slope | 0 | Crisp arrival, soft settle. |\n\n");
    prompt.push_str("Use varied tangents for expressive motion — don't default to all-zero. ");
    prompt.push_str("For example, a walk cycle might use ease-out tangents on foot contact keyframes ");
    prompt.push_str("and ease-in tangents approaching the apex of a swing.\n\n");

    // Valid enums & constraints
    prompt.push_str("Valid property values: \"position\", \"rotation\", \"scale\"\n");
    prompt.push_str("Valid axis values: \"x\", \"y\", \"z\"\n");
    prompt.push_str("Rotation order: always \"ZXY\"\n");
    prompt.push_str("Rotation range: -360 to 360 degrees.\n");
    prompt.push_str("For looping animations (`loop: true`), the first and last keyframe of every curve MUST have the same `v` value to ensure seamless looping.\n\n");

    // Event guidance
    prompt.push_str("When generating animations with natural sound/VFX trigger points ");
    prompt.push_str("(footsteps, impacts, swooshes), include an `events` array. ");
    prompt.push_str("Common event names: PlayFootstep, PlayImpact, SpawnDust, EnableTrail, DisableTrail.\n\n");

    // Patch mode guidance for tweak
    if *request_type == RequestType::Tweak {
        prompt.push_str("## Patch vs Full Response\n");
        prompt.push_str("For changes affecting a small number of bones (~10 or fewer), ");
        prompt.push_str("respond with `ai-animator-patch-v1` containing only the changed curves. ");
        prompt.push_str("For extensive changes affecting most of the skeleton, ");
        prompt.push_str("respond with a full `ai-animator-clip-v1` replacement.\n");
        prompt.push_str("IMPORTANT: Set the patch `targetClip` field to the `id` value from the Current Clip Data below.\n\n");
    }

    // Output instruction
    prompt.push_str("Respond with ONLY a valid JSON object. No markdown fencing, no explanation text.\n");

    prompt
}

// ---------------------------------------------------------------------------
// L2: Skeleton
// ---------------------------------------------------------------------------

fn render_l2_full(skeleton: &Skeleton) -> String {
    let mut s = String::from("## Skeleton\n");
    s.push_str(&format!("Name: {} ({} bones, type: {:?})\n\n", skeleton.name, skeleton.bone_count, skeleton.skeleton_type));
    s.push_str("Bone hierarchy with rest poses and descriptions:\n");

    for bone in &skeleton.bones {
        let display_name = bone.mapped_name.as_deref().unwrap_or(&bone.name);
        s.push_str(&format!("- **{}** (path: `{}`)", display_name, bone.path));
        if let Some(parent) = &bone.parent {
            s.push_str(&format!(" parent: {}", parent));
        }
        s.push_str(&format!(
            " rest: pos[{:.3},{:.3},{:.3}] rot[{:.3},{:.3},{:.3},{:.3}]",
            bone.rest_position[0], bone.rest_position[1], bone.rest_position[2],
            bone.rest_rotation[0], bone.rest_rotation[1], bone.rest_rotation[2], bone.rest_rotation[3],
        ));
        if let Some(desc) = &bone.description {
            s.push_str(&format!(" — {}", desc));
        }
        s.push('\n');
    }
    s.push('\n');
    s
}

fn render_l2_names_only(skeleton: &Skeleton) -> String {
    let mut s = String::from("## Skeleton (names only)\n");
    s.push_str(&format!("Name: {} ({} bones)\n", skeleton.name, skeleton.bone_count));
    s.push_str("Valid bone paths: ");
    s.push_str(&skeleton.valid_paths.join(", "));
    s.push_str("\n\n");
    s
}

/// Check if L2-full exceeds 20% of budget → auto-degrade to names-only.
fn should_degrade_l2(skeleton: &Skeleton, budget: usize) -> bool {
    let full = render_l2_full(skeleton);
    let tokens = estimate_tokens(&full);
    tokens > budget / 5
}

// ---------------------------------------------------------------------------
// L3: Style Context
// ---------------------------------------------------------------------------

fn render_l3(profile: &StyleProfile) -> String {
    let mut s = String::from("## Animation Style Context\n");
    s.push_str(&format!("Summary: {}\n", profile.summary));
    if !profile.tags.is_empty() {
        s.push_str(&format!("Tags: {}\n", profile.tags.join(", ")));
    }
    if !profile.metrics.is_empty() {
        s.push_str("Metrics:\n");
        for (k, v) in &profile.metrics {
            s.push_str(&format!("- {}: {}\n", k, v));
        }
    }
    s.push('\n');
    s
}

// ---------------------------------------------------------------------------
// L4: Clip State
// ---------------------------------------------------------------------------

fn render_l4(clip: &AnimationClip) -> String {
    let mut s = String::from("## Current Clip Data\n");
    s.push_str(&format!("```json\n{}\n```\n\n", serde_json::to_string_pretty(clip).unwrap_or_default()));
    s
}

fn render_l4_analysis(clips: &[AnimationClip]) -> String {
    let mut s = String::from("## Reference Clips for Analysis\n");
    for (i, clip) in clips.iter().enumerate() {
        s.push_str(&format!("### Clip {} — {}\n", i + 1, clip.name));
        s.push_str(&format!("```json\n{}\n```\n\n", serde_json::to_string_pretty(clip).unwrap_or_default()));
    }
    s
}

// ---------------------------------------------------------------------------
// L4b: Referenced Clip
// ---------------------------------------------------------------------------

fn render_l4b(clip: &AnimationClip) -> String {
    let mut s = String::from("## Referenced Clip\n");
    s.push_str(&format!("The user is referencing this clip (\"{}\" / {}):\n", clip.name, clip.id));
    s.push_str(&format!("```json\n{}\n```\n\n", serde_json::to_string_pretty(clip).unwrap_or_default()));
    s
}

// ---------------------------------------------------------------------------
// L5: Session Summary
// ---------------------------------------------------------------------------

fn render_l5(history: &SessionHistory, max_turns: usize) -> String {
    if history.turns.is_empty() {
        return String::new();
    }

    let mut s = String::from("## Session History\n");
    let turns_to_include = if history.turns.len() > max_turns {
        &history.turns[history.turns.len() - max_turns..]
    } else {
        &history.turns
    };

    for turn in turns_to_include {
        let role = match turn.role {
            crate::models::TurnRole::User => "User",
            crate::models::TurnRole::Assistant => "Assistant",
        };
        if let Some(content) = &turn.content {
            s.push_str(&format!("- **{}**: {}\n", role, content));
        }
        if let Some(action) = &turn.action {
            if let Some(summary) = &turn.summary {
                s.push_str(&format!("- **{}** [{}]: {}\n", role, action, summary));
            }
        }
    }
    s.push('\n');
    s
}

/// Compact session history when it exceeds 70% of the token budget.
///
/// Older turns are summarized into a single system-level summary line,
/// preserving only the most recent `keep_recent` turns verbatim.
/// This prevents unbounded context growth while retaining the latest
/// conversational context.
fn compact_history_if_needed(
    history: &SessionHistory,
    budget: usize,
    keep_recent: usize,
) -> SessionHistory {
    let full_render = render_l5(history, history.turns.len());
    let full_tokens = estimate_tokens(&full_render);
    let threshold = budget * 70 / 100;

    if full_tokens <= threshold || history.turns.len() <= keep_recent {
        return history.clone();
    }

    // Split into old (to summarize) and recent (to keep verbatim)
    let split_at = history.turns.len() - keep_recent;
    let old_turns = &history.turns[..split_at];
    let recent_turns = &history.turns[split_at..];

    // Build a compact summary of old turns
    let mut summary_parts: Vec<String> = Vec::new();
    for turn in old_turns {
        let role = match turn.role {
            crate::models::TurnRole::User => "User",
            crate::models::TurnRole::Assistant => "Asst",
        };
        if let Some(content) = &turn.content {
            // Truncate long messages to 80 chars for the summary (UTF-8 safe)
            let truncated = if content.chars().count() > 80 {
                let end: String = content.chars().take(77).collect();
                format!("{}...", end)
            } else {
                content.clone()
            };
            summary_parts.push(format!("{}: {}", role, truncated));
        } else if let Some(action) = &turn.action {
            let desc = turn.summary.as_deref().unwrap_or("(no summary)");
            let truncated = if desc.chars().count() > 80 {
                let end: String = desc.chars().take(77).collect();
                format!("{}...", end)
            } else {
                desc.to_string()
            };
            summary_parts.push(format!("{} [{}]: {}", role, action, truncated));
        }
    }

    let summary_text = format!(
        "[Compacted {} earlier turns: {}]",
        old_turns.len(),
        summary_parts.join("; "),
    );

    // Create a synthetic summary turn + the recent turns
    let mut compacted_turns = vec![crate::models::SessionTurn {
        role: crate::models::TurnRole::Assistant,
        content: Some(summary_text),
        action: None,
        clip_id: None,
        summary: None,
        timestamp: old_turns.last().map(|t| t.timestamp.clone()).unwrap_or_default(),
    }];
    compacted_turns.extend_from_slice(recent_turns);

    SessionHistory {
        clip_id: history.clip_id.clone(),
        clip_name: history.clip_name.clone(),
        turns: compacted_turns,
    }
}

// ---------------------------------------------------------------------------
// L6: User Message
// ---------------------------------------------------------------------------

fn render_l6(ctx: &PromptContext) -> String {
    match ctx.request_type {
        RequestType::AnalyzeContext => {
            let mut s = String::from("Analyze the animation style of the provided reference clips. ");
            s.push_str("Identify common patterns in timing, easing, spacing, and motion quality. ");
            s.push_str("Respond with an ai-animator-style-v1 JSON object.");
            if let Some(correction) = &ctx.correction {
                s.push_str(&format!("\n\nCorrection from user: {}", correction));
            }
            s
        }
        _ => ctx.user_message.clone(),
    }
}

// ---------------------------------------------------------------------------
// Assembler
// ---------------------------------------------------------------------------

/// Assemble the full prompt from context, respecting token budget and trimming cascade.
#[allow(unused_assignments)]
pub fn assemble_prompt(ctx: &PromptContext) -> Result<AssembledPrompt, String> {
    let budget = ctx.budget;
    if budget == 0 {
        return Err("Token budget is zero — cannot assemble prompt.".to_string());
    }

    let mut report = LayerReport::default();

    // L1: Always included
    let l1 = render_l1(&ctx.request_type);
    report.l1_tokens = estimate_tokens(&l1);

    // L6: Always included
    let l6 = render_l6(ctx);
    report.l6_tokens = estimate_tokens(&l6);

    let fixed_tokens = report.l1_tokens + report.l6_tokens;
    if fixed_tokens > budget {
        return Err(format!(
            "System prompt + user message ({} tokens) exceeds budget ({} tokens).",
            fixed_tokens, budget
        ));
    }

    let mut remaining = budget - fixed_tokens;

    // L2: Skeleton
    let l2 = if let Some(skeleton) = &ctx.skeleton {
        if ctx.request_type == RequestType::AnalyzeContext {
            // analyze-context uses names-only
            let text = render_l2_names_only(skeleton);
            report.l2_degraded = true;
            text
        } else if should_degrade_l2(skeleton, budget) {
            let text = render_l2_names_only(skeleton);
            report.l2_degraded = true;
            report.trimming_applied.push("L2 auto-degraded to names-only (>20% of budget)".to_string());
            text
        } else {
            render_l2_full(skeleton)
        }
    } else {
        String::new()
    };
    report.l2_tokens = estimate_tokens(&l2);
    remaining = remaining.saturating_sub(report.l2_tokens);

    // L3: Style Context (omitted for analyze-context)
    let l3 = if ctx.request_type != RequestType::AnalyzeContext {
        if let Some(profile) = &ctx.style_profile {
            let text = render_l3(profile);
            let tokens = estimate_tokens(&text);
            if tokens <= remaining {
                report.l3_included = true;
                report.l3_tokens = tokens;
                remaining -= tokens;
                text
            } else {
                String::new()
            }
        } else {
            String::new()
        }
    } else {
        String::new()
    };

    // L4: Clip State
    let l4 = match ctx.request_type {
        RequestType::Generate => String::new(),
        RequestType::Tweak | RequestType::Vary => {
            if let Some(clip) = &ctx.current_clip {
                let text = render_l4(clip);
                let tokens = estimate_tokens(&text);
                report.l4_tokens = tokens;
                remaining = remaining.saturating_sub(tokens);
                text
            } else {
                String::new()
            }
        }
        RequestType::AnalyzeContext => {
            let text = render_l4_analysis(&ctx.analysis_clips);
            let tokens = estimate_tokens(&text);
            report.l4_tokens = tokens;
            remaining = remaining.saturating_sub(tokens);
            text
        }
    };

    // L4b: Referenced Clip (omitted for analyze-context)
    let l4b = if ctx.request_type != RequestType::AnalyzeContext {
        if let Some(clip) = &ctx.referenced_clip {
            let text = render_l4b(clip);
            let tokens = estimate_tokens(&text);
            if tokens <= remaining {
                report.l4b_included = true;
                report.l4b_tokens = tokens;
                remaining -= tokens;
                text
            } else {
                String::new()
            }
        } else {
            String::new()
        }
    } else {
        String::new()
    };

    // L5: Session Summary (omitted for analyze-context)
    let l5 = if ctx.request_type != RequestType::AnalyzeContext {
        if let Some(history) = &ctx.session_history {
            // Compact history if it exceeds 70% of budget (keep 6 recent turns verbatim)
            let compacted = compact_history_if_needed(history, budget, 6);
            let history = &compacted;
            let max_turns = 20;
            let text = render_l5(history, max_turns);
            let tokens = estimate_tokens(&text);
            if tokens <= remaining {
                report.l5_tokens = tokens;
                report.l5_turns_included = history.turns.len().min(max_turns);
                remaining -= tokens;
                text
            } else {
                // Try with fewer turns
                let mut trimmed = String::new();
                for n in (1..=max_turns).rev() {
                    let t = render_l5(history, n);
                    let tok = estimate_tokens(&t);
                    if tok <= remaining {
                        trimmed = t;
                        report.l5_tokens = tok;
                        report.l5_turns_included = n;
                        remaining -= tok;
                        report.trimming_applied.push(format!("L5 trimmed to {} turns", n));
                        break;
                    }
                }
                trimmed
            }
        } else {
            String::new()
        }
    } else {
        String::new()
    };

    // Now apply trimming cascade if over budget
    let mut layers = Layers { l1, l2, l3, l4, l4b, l5, l6 };
    let total = compute_total(&layers);
    report.total_tokens = total;

    if total > budget {
        apply_trimming_cascade(&mut layers, &mut report, ctx, budget);
    }

    // L1 is the system prompt (stable across requests, cacheable by API backends).
    let system_prompt = layers.l1.clone();
    // L2-L6 form the user prompt (varies per request).
    let user_prompt = format!(
        "{}{}{}{}{}{}",
        layers.l2, layers.l3, layers.l4, layers.l4b, layers.l5, layers.l6
    );
    // Combined text for CLI backends that use a single prompt string.
    let text = format!("{}{}", system_prompt, user_prompt);
    report.total_tokens = estimate_tokens(&text);

    Ok(AssembledPrompt {
        estimated_tokens: report.total_tokens,
        text,
        system_prompt,
        user_prompt,
        layer_report: report,
    })
}

struct Layers {
    l1: String,
    l2: String,
    l3: String,
    l4: String,
    l4b: String,
    l5: String,
    l6: String,
}

fn compute_total(layers: &Layers) -> usize {
    estimate_tokens(&layers.l1)
        + estimate_tokens(&layers.l2)
        + estimate_tokens(&layers.l3)
        + estimate_tokens(&layers.l4)
        + estimate_tokens(&layers.l4b)
        + estimate_tokens(&layers.l5)
        + estimate_tokens(&layers.l6)
}

fn apply_trimming_cascade(
    layers: &mut Layers,
    report: &mut LayerReport,
    ctx: &PromptContext,
    budget: usize,
) {
    // Step 1: Drop L4b
    if !layers.l4b.is_empty() {
        layers.l4b.clear();
        report.l4b_included = false;
        report.l4b_tokens = 0;
        report.trimming_applied.push("Dropped L4b (referenced clip)".to_string());
        if compute_total(layers) <= budget {
            return;
        }
    }

    // Step 2: Drop L3
    if !layers.l3.is_empty() {
        layers.l3.clear();
        report.l3_included = false;
        report.l3_tokens = 0;
        report.trimming_applied.push("Dropped L3 (style context)".to_string());
        if compute_total(layers) <= budget {
            return;
        }
    }

    // Step 3: Truncate L5 (oldest turns first)
    if !layers.l5.is_empty() {
        layers.l5.clear();
        report.l5_tokens = 0;
        report.l5_turns_included = 0;
        report.trimming_applied.push("Dropped L5 (session history)".to_string());
        if compute_total(layers) <= budget {
            return;
        }
    }

    // Step 4: Degrade L2 to names-only
    if !report.l2_degraded {
        if let Some(skeleton) = &ctx.skeleton {
            layers.l2 = render_l2_names_only(skeleton);
            report.l2_degraded = true;
            report.l2_tokens = estimate_tokens(&layers.l2);
            report.trimming_applied.push("Degraded L2 to names-only".to_string());
            if compute_total(layers) <= budget {
                return;
            }
        }
    }

    // Step 5: Truncate L4 (can't do much here without bone-level filtering)
    // For now, just note that we couldn't fit within budget.

    // Step 6: Reject
    report.trimming_applied.push("WARNING: Prompt still exceeds budget after full trimming cascade".to_string());
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::*;
    use std::collections::HashMap;

    fn make_skeleton(bone_count: usize) -> Skeleton {
        let mut bone_data = Vec::new();
        let root = ("Root".to_string(), None, [0.0, 0.0, 0.0], [0.0, 0.0, 0.0, 1.0]);
        bone_data.push(root);
        for i in 1..bone_count {
            bone_data.push((
                format!("Bone{}", i),
                Some(if i == 1 { "Root".to_string() } else { format!("Bone{}", i - 1) }),
                [0.0, 0.0, 0.0],
                [0.0, 0.0, 0.0, 1.0],
            ));
        }
        Skeleton::from_bones("TestRig", SkeletonType::Humanoid, bone_data)
    }

    fn minimal_context(request_type: RequestType) -> PromptContext {
        PromptContext {
            request_type,
            user_message: "Create a walk cycle".to_string(),
            skeleton: Some(make_skeleton(7)),
            style_profile: None,
            current_clip: None,
            referenced_clip: None,
            session_history: None,
            analysis_clips: vec![],
            correction: None,
            budget: 73_000,
        }
    }

    #[test]
    fn test_assemble_generate_prompt() {
        let ctx = minimal_context(RequestType::Generate);
        let result = assemble_prompt(&ctx).unwrap();
        assert!(result.text.contains("ai-animator-clip-v1"));
        assert!(result.text.contains("Create a walk cycle"));
        assert!(result.text.contains("Skeleton"));
        // Should NOT contain patch guidance for generate
        assert!(!result.text.contains("Patch vs Full"));
    }

    #[test]
    fn test_assemble_tweak_prompt_includes_patch_guidance() {
        let mut ctx = minimal_context(RequestType::Tweak);
        ctx.current_clip = Some(AnimationClip {
            schema: "ai-animator-clip-v1".to_string(),
            id: "c_test1".to_string(),
            name: "test".to_string(),
            duration: 1.0,
            fps: 30,
            is_loop: false,
            rotation_order: "ZXY".to_string(),
            curves: vec![],
            events: vec![],
            _passthrough: None,
            metadata: ClipMetadata {
                description: "test".to_string(),
                created_by: CreatedBy::Generate,
                source_prompt: None,
                parent_clip: None,
                created_at: "2026-03-20T14:30:00Z".to_string(),
                backend: None,
            },
        });
        let result = assemble_prompt(&ctx).unwrap();
        assert!(result.text.contains("Patch vs Full"));
        assert!(result.text.contains("Current Clip Data"));
    }

    #[test]
    fn test_assemble_analyze_context() {
        let mut ctx = minimal_context(RequestType::AnalyzeContext);
        ctx.user_message = String::new(); // auto-generated for analyze
        ctx.analysis_clips = vec![AnimationClip {
            schema: "ai-animator-clip-v1".to_string(),
            id: "c_test1".to_string(),
            name: "walk".to_string(),
            duration: 1.0,
            fps: 30,
            is_loop: false,
            rotation_order: "ZXY".to_string(),
            curves: vec![],
            events: vec![],
            _passthrough: None,
            metadata: ClipMetadata {
                description: "test".to_string(),
                created_by: CreatedBy::Generate,
                source_prompt: None,
                parent_clip: None,
                created_at: "2026-03-20T14:30:00Z".to_string(),
                backend: None,
            },
        }];
        let result = assemble_prompt(&ctx).unwrap();
        assert!(result.text.contains("Reference Clips for Analysis"));
        assert!(result.text.contains("ai-animator-style-v1"));
        assert!(result.layer_report.l2_degraded); // analyze-context always names-only
    }

    #[test]
    fn test_zero_budget_rejected() {
        let mut ctx = minimal_context(RequestType::Generate);
        ctx.budget = 0;
        let result = assemble_prompt(&ctx);
        assert!(result.is_err());
    }

    #[test]
    fn test_trimming_cascade_drops_l4b_first() {
        let mut ctx = minimal_context(RequestType::Tweak);
        // L1 alone is ~1300 tokens. Set budget just barely above L1+L2+L4+L6
        // so that L4b and L3 can't fit and must be trimmed.
        ctx.budget = 1500;
        ctx.current_clip = Some(AnimationClip {
            schema: "ai-animator-clip-v1".to_string(),
            id: "c_test1".to_string(),
            name: "test".to_string(),
            duration: 1.0,
            fps: 30,
            is_loop: false,
            rotation_order: "ZXY".to_string(),
            curves: vec![],
            events: vec![],
            _passthrough: None,
            metadata: ClipMetadata {
                description: "test".to_string(),
                created_by: CreatedBy::Generate,
                source_prompt: None,
                parent_clip: None,
                created_at: "2026-03-20T14:30:00Z".to_string(),
                backend: None,
            },
        });
        ctx.referenced_clip = ctx.current_clip.clone();
        ctx.style_profile = Some(StyleProfile {
            version: 1,
            summary: "Fast transitions with lots of detail that takes up token space".to_string(),
            tags: vec!["snappy".to_string(), "dynamic".to_string(), "bold".to_string()],
            metrics: HashMap::new(),
            reference_clips: vec![],
            analyzed_at: "2026-03-20T14:30:00Z".to_string(),
        });
        let result = assemble_prompt(&ctx).unwrap();
        // With tight budget, either trimming was applied or layers were dropped during assembly
        // L4b should not be included since there isn't enough room
        assert!(
            !result.layer_report.trimming_applied.is_empty() || !result.layer_report.l4b_included,
            "Expected trimming to drop L4b, report: {:?}",
            result.layer_report,
        );
    }

    #[test]
    fn test_l2_auto_degrade_large_skeleton() {
        let mut ctx = minimal_context(RequestType::Generate);
        ctx.skeleton = Some(make_skeleton(200)); // Large skeleton
        ctx.budget = 5000; // Tight budget — L2-full would be >20%
        let result = assemble_prompt(&ctx).unwrap();
        assert!(result.layer_report.l2_degraded);
    }

    #[test]
    fn test_session_history_included() {
        let mut ctx = minimal_context(RequestType::Tweak);
        ctx.current_clip = Some(AnimationClip {
            schema: "ai-animator-clip-v1".to_string(),
            id: "c_test1".to_string(),
            name: "test".to_string(),
            duration: 1.0,
            fps: 30,
            is_loop: false,
            rotation_order: "ZXY".to_string(),
            curves: vec![],
            events: vec![],
            _passthrough: None,
            metadata: ClipMetadata {
                description: "test".to_string(),
                created_by: CreatedBy::Generate,
                source_prompt: None,
                parent_clip: None,
                created_at: "2026-03-20T14:30:00Z".to_string(),
                backend: None,
            },
        });
        ctx.session_history = Some(SessionHistory {
            clip_id: "c_test1".to_string(),
            clip_name: "test".to_string(),
            turns: vec![
                SessionTurn {
                    role: TurnRole::User,
                    content: Some("make it bouncier".to_string()),
                    action: None,
                    clip_id: None,
                    summary: None,
                    timestamp: "2026-03-20T10:00:00Z".to_string(),
                },
                SessionTurn {
                    role: TurnRole::Assistant,
                    content: None,
                    action: Some("tweak".to_string()),
                    clip_id: Some("c_test1".to_string()),
                    summary: Some("Increased bounce amplitude".to_string()),
                    timestamp: "2026-03-20T10:00:15Z".to_string(),
                },
            ],
        });
        let result = assemble_prompt(&ctx).unwrap();
        assert!(result.text.contains("Session History"));
        assert!(result.text.contains("make it bouncier"));
        assert!(result.layer_report.l5_turns_included > 0);
    }
}
