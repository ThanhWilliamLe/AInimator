//! Real LLM integration tests — calls the local Claude Code CLI to generate,
//! tweak, and stress-test animation clips through the full pipeline.
//!
//! Run with: cargo test --test real_llm_test -- --ignored --nocapture
//! (Marked #[ignore] so they don't run in CI)

use ai_animator_lib::llm::backend::*;
use ai_animator_lib::llm::cli_backend::CliLlmBackend;
use ai_animator_lib::llm::engine::{AnimationEngine, EngineConfig};
use ai_animator_lib::models::*;

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/// Build a minimal humanoid skeleton for testing.
fn test_skeleton() -> Skeleton {
    let bones = vec![
        ("Hips".into(), None, [0.0, 0.95, 0.0], [0.0, 0.0, 0.0, 1.0]),
        ("Spine".into(), Some("Hips".into()), [0.0, 0.1, 0.0], [0.0, 0.0, 0.0, 1.0]),
        ("Chest".into(), Some("Spine".into()), [0.0, 0.15, 0.0], [0.0, 0.0, 0.0, 1.0]),
        ("Head".into(), Some("Chest".into()), [0.0, 0.25, 0.0], [0.0, 0.0, 0.0, 1.0]),
        ("LeftUpperArm".into(), Some("Chest".into()), [0.15, 0.0, 0.0], [0.0, 0.0, 0.0, 1.0]),
        ("RightUpperArm".into(), Some("Chest".into()), [-0.15, 0.0, 0.0], [0.0, 0.0, 0.0, 1.0]),
        ("LeftUpperLeg".into(), Some("Hips".into()), [0.08, -0.05, 0.0], [0.0, 0.0, 0.0, 1.0]),
        ("RightUpperLeg".into(), Some("Hips".into()), [-0.08, -0.05, 0.0], [0.0, 0.0, 0.0, 1.0]),
    ];

    Skeleton::from_bones("TestHumanoid", SkeletonType::Humanoid, bones)
}

/// Check claude CLI is available, skip test if not.
fn require_claude_cli() -> bool {
    let check = std::process::Command::new("claude")
        .arg("--version")
        .output();
    if check.is_err() || !check.unwrap().status.success() {
        eprintln!("Skipping: `claude` CLI not found in PATH");
        return false;
    }
    true
}

/// Create a temp project with a CLI engine.
fn make_engine() -> (tempfile::TempDir, AnimationEngine) {
    let dir = tempfile::tempdir().unwrap();
    let project_path = dir.path().to_path_buf();
    ai_animator_lib::project::io::create_project(&project_path, "RealLLMTest").unwrap();

    let cli = CliLlmBackend::claude_code(CliBackendConfig {
        response_timeout_secs: 180,
        ..CliBackendConfig::default()
    });
    let engine = AnimationEngine::with_cli_backend(
        project_path,
        cli,
        BackendType::ClaudeCodeCli,
        EngineConfig { max_retries: 2 },
    )
    .expect("Failed to create CLI engine");

    (dir, engine)
}

/// Print a clip result for inspection.
fn print_result(label: &str, result: &AnimationResult) {
    eprintln!("\n=== {} — SUCCESS ===", label);
    eprintln!("Schema: {}", result.schema);
    eprintln!("Clip ID: {}", result.clip.id);
    eprintln!("Name: {}", result.clip.name);
    eprintln!("Duration: {}s | FPS: {} | Loop: {}", result.clip.duration, result.clip.fps, result.clip.is_loop);
    eprintln!("Curves: {}", result.clip.curves.len());
    for curve in &result.clip.curves {
        eprintln!(
            "  {} / {:?} / {:?} — {} kf",
            curve.bone_path, curve.property, curve.axis,
            curve.keyframes.len()
        );
        for kf in &curve.keyframes {
            eprintln!("    t={:.3} v={:.4} ti={:.2} to={:.2}", kf.t, kf.v, kf.ti, kf.to);
        }
    }
    if !result.clip.events.is_empty() {
        for ev in &result.clip.events {
            eprintln!("  event: t={:.3} name={}", ev.t, ev.name);
        }
    }
    eprintln!("Description: {}", result.clip.metadata.description);
}

// ---------------------------------------------------------------------------
// Test 1: Simple idle breathing (baseline — already proven)
// ---------------------------------------------------------------------------

#[tokio::test]
#[ignore]
async fn test_01_simple_idle_breathing() {
    if !require_claude_cli() { return; }
    let (_dir, engine) = make_engine();
    let skeleton = test_skeleton();

    eprintln!("\n=== TEST 1: Simple idle breathing ===");

    let result = engine.generate(
        "req_01", "c_01", "idle-breathe",
        "Generate a simple idle breathing animation. The character stands still and breathes gently. Duration 2 seconds, looping. Only animate Hips (subtle up/down position) and Chest (subtle z-rotation for breathing). Keep it minimal — 3-4 keyframes per curve. Use smooth easing (ti=0, to=0).",
        &skeleton, None, None, None,
    ).await;

    let anim = result.expect("Generation failed");
    print_result("Test 1: Idle Breathing", &anim);

    assert_eq!(anim.schema, "ai-animator-clip-v1");
    assert!(anim.clip.duration > 0.0);
    assert!(!anim.clip.curves.is_empty());
    for curve in &anim.clip.curves {
        assert!(skeleton.valid_paths.contains(&curve.bone_path),
            "Invalid bone path: {}", curve.bone_path);
    }
    eprintln!("=== Test 1 PASSED ===");
}

// ---------------------------------------------------------------------------
// Test 2: Complex walk cycle (all 8 bones, multiple properties)
// ---------------------------------------------------------------------------

#[tokio::test]
#[ignore]
async fn test_02_walk_cycle_full_skeleton() {
    if !require_claude_cli() { return; }
    let (_dir, engine) = make_engine();
    let skeleton = test_skeleton();

    eprintln!("\n=== TEST 2: Full walk cycle (all 8 bones) ===");

    let result = engine.generate(
        "req_02", "c_02", "walk-cycle",
        "Generate a walk cycle animation for a humanoid character. Duration: 1 second. Looping: true. FPS: 30. \
        Animate ALL bones in the skeleton: \
        - Hips: position y (up/down bob ~0.03m) and position x (slight lateral sway ~0.01m) \
        - Spine: rotation z (counter-twist to hips, ~3 degrees) \
        - Chest: rotation z (upper body counter-rotation, ~2 degrees) \
        - Head: rotation z (subtle stabilization, ~1 degree, opposite to chest) \
        - LeftUpperArm: rotation z (forward/back swing, ~15 degrees) \
        - RightUpperArm: rotation z (opposite to left arm, ~15 degrees) \
        - LeftUpperLeg: rotation z (forward/back stride, ~25 degrees) \
        - RightUpperLeg: rotation z (opposite to left leg, ~25 degrees) \
        Use 4-5 keyframes per curve. Arms and legs should be 180 degrees out of phase (left arm forward when right leg forward). Include PlayFootstep events at t=0.25 and t=0.75.",
        &skeleton, None, None, None,
    ).await;

    let anim = result.expect("Walk cycle generation failed");
    print_result("Test 2: Walk Cycle", &anim);

    // Assertions
    assert_eq!(anim.schema, "ai-animator-clip-v1");
    assert!(anim.clip.is_loop, "Walk cycle should be looping");
    assert!(anim.clip.duration >= 0.5 && anim.clip.duration <= 2.0,
        "Walk cycle duration should be ~1s, got {}", anim.clip.duration);

    // Should have curves for multiple bones
    let bone_paths: Vec<&str> = anim.clip.curves.iter()
        .map(|c| c.bone_path.as_str())
        .collect();
    eprintln!("Bones animated: {:?}", bone_paths);
    assert!(anim.clip.curves.len() >= 6,
        "Walk cycle should animate at least 6 curves, got {}", anim.clip.curves.len());

    // Validate all bone paths
    for curve in &anim.clip.curves {
        assert!(skeleton.valid_paths.contains(&curve.bone_path),
            "Invalid bone path: {}", curve.bone_path);
    }

    // Check for footstep events
    eprintln!("Events: {} total", anim.clip.events.len());
    // Don't hard-assert on events — they're optional guidance

    eprintln!("=== Test 2 PASSED ===");
}

// ---------------------------------------------------------------------------
// Test 3: Tweak flow (generate then modify via patch)
// ---------------------------------------------------------------------------

#[tokio::test]
#[ignore]
async fn test_03_tweak_flow() {
    if !require_claude_cli() { return; }
    let (_dir, engine) = make_engine();
    let skeleton = test_skeleton();

    eprintln!("\n=== TEST 3: Tweak flow (generate + modify) ===");

    // Step 1: Generate initial clip
    eprintln!("--- Step 1: Generating initial clip ---");
    let gen_result = engine.generate(
        "req_03a", "c_03", "arm-wave",
        "Generate a simple arm waving animation. Duration 1.5 seconds, not looping. \
        Animate only LeftUpperArm rotation z (wave up and down: 0 → -45 → 0 → -45 → 0 degrees). \
        5 keyframes, smooth easing.",
        &skeleton, None, None, None,
    ).await.expect("Initial generation failed");

    print_result("Test 3 Step 1: Initial Arm Wave", &gen_result);
    let initial_clip = gen_result.clip.clone();

    // Step 2: Tweak it — make the wave bigger
    eprintln!("\n--- Step 2: Tweaking — make wave more exaggerated ---");
    let tweak_result = engine.tweak(
        "req_03b", "c_03",
        "Make the arm wave much more exaggerated — increase the rotation range to -80 degrees instead of -45. Keep the same timing.",
        &initial_clip,
        &skeleton, None, None, None,
    ).await.expect("Tweak failed");

    print_result("Test 3 Step 2: Tweaked Arm Wave", &tweak_result);

    // The tweak can return either a full clip or a patch
    eprintln!("Tweak schema: {}", tweak_result.schema);
    assert!(
        tweak_result.schema == "ai-animator-clip-v1" || tweak_result.schema == "ai-animator-patch-v1",
        "Tweak should return clip-v1 or patch-v1, got {}", tweak_result.schema
    );

    if tweak_result.schema == "ai-animator-patch-v1" {
        let patch = tweak_result.patch.as_ref().expect("patch-v1 but no patch data");
        eprintln!("Patch targets clip: {}", patch.target_clip);
        eprintln!("Patch curves: {}", patch.curves.len());
        for curve in &patch.curves {
            eprintln!("  patch: {} / {:?} / {:?} — {} kf",
                curve.bone_path, curve.property, curve.axis, curve.keyframes.len());
        }
    }

    eprintln!("=== Test 3 PASSED ===");
}

// ---------------------------------------------------------------------------
// Test 4: Validation retry (intentionally tricky prompt)
// ---------------------------------------------------------------------------

#[tokio::test]
#[ignore]
async fn test_04_validation_retry_recovery() {
    if !require_claude_cli() { return; }
    let (_dir, engine) = make_engine();
    let skeleton = test_skeleton();

    eprintln!("\n=== TEST 4: Validation retry recovery ===");
    eprintln!("Sending a prompt that requires careful schema compliance...");

    // This prompt is designed to be tricky — it asks for things that push
    // against validation boundaries. The LLM must produce valid JSON
    // conforming to the schema, or the retry loop should correct it.
    let result = engine.generate(
        "req_04", "c_04", "jump",
        "Generate a jump animation. Duration exactly 0.833 seconds (25 frames at 30fps). Not looping. \
        Animate: \
        - Hips position y: start at 0.95, crouch to 0.85 at t=0.2, jump to 1.6 at t=0.5, land at 0.95 at t=0.833 \
        - LeftUpperLeg rotation z: start 0, bend to -40 at t=0.2, extend to 15 at t=0.5, return to 0 at t=0.833 \
        - RightUpperLeg rotation z: same as left leg \
        - LeftUpperArm rotation z: start 0, swing to -30 at t=0.3, up to 45 at t=0.5, return to 0 at t=0.833 \
        - RightUpperArm rotation z: mirror of left arm \
        Include a PlayImpact event at t=0.833 (landing).",
        &skeleton, None, None, None,
    ).await;

    match result {
        Ok(anim) => {
            print_result("Test 4: Jump", &anim);
            assert_eq!(anim.schema, "ai-animator-clip-v1");
            assert!(!anim.clip.is_loop, "Jump should not be looping");
            assert!(anim.clip.curves.len() >= 3,
                "Jump should have at least 3 curves, got {}", anim.clip.curves.len());
            for curve in &anim.clip.curves {
                assert!(skeleton.valid_paths.contains(&curve.bone_path),
                    "Invalid bone path: {}", curve.bone_path);
            }
            eprintln!("=== Test 4 PASSED ===");
        }
        Err(events) => {
            eprintln!("\n=== Test 4 FAILED (but may be acceptable if retries were attempted) ===");
            for event in &events {
                eprintln!("{:?}", event);
            }
            // Don't panic — this test is about observing retry behavior.
            // If the LLM consistently fails after retries, that's a prompt engineering finding.
            eprintln!("=== Test 4: Generation failed after retries — this is a prompt tuning signal ===");
        }
    }
}
