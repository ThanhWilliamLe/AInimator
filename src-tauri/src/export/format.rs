use crate::models::AnimationClip;

/// Trait for animation export formats.
///
/// Implementors serialize an `AnimationClip` to a specific file format
/// (e.g., Unity .anim YAML, .fbx, .glTF). The export pipeline delegates
/// format-specific logic through this trait, so new formats can be added
/// without changing the pipeline itself.
pub trait ExportFormat {
    /// The file extension this format produces (without the leading dot).
    /// Example: `"anim"`, `"fbx"`, `"gltf"`.
    fn extension(&self) -> &str;

    /// Serialize a clip to the format's byte representation.
    fn serialize(&self, clip: &AnimationClip) -> Result<Vec<u8>, String>;

    /// Generate the content for a sidecar metadata file, if the format uses one.
    /// Returns `None` if no sidecar is needed (e.g., .fbx, .glTF).
    fn sidecar_content(&self, clip: &AnimationClip) -> Result<Option<SidecarFile>, String>;
}

/// A sidecar file to write alongside the main export file.
#[derive(Debug, Clone)]
pub struct SidecarFile {
    /// Extension for the sidecar (e.g., `"anim.meta"` for Unity).
    pub extension: String,
    /// Content of the sidecar file.
    pub content: Vec<u8>,
}

/// Unity .anim format exporter. Implements `ExportFormat` by delegating to
/// the existing `anim::serializer` module.
pub struct UnityAnimFormat;

impl ExportFormat for UnityAnimFormat {
    fn extension(&self) -> &str {
        "anim"
    }

    fn serialize(&self, clip: &AnimationClip) -> Result<Vec<u8>, String> {
        let yaml = crate::anim::serializer::serialize_anim(clip)?;
        Ok(yaml.into_bytes())
    }

    fn sidecar_content(&self, clip: &AnimationClip) -> Result<Option<SidecarFile>, String> {
        let guid = super::pipeline::deterministic_guid_sha256(&clip.id);
        let meta = format!(
            "fileFormatVersion: 2\nguid: {}\nNativeFormatImporter:\n  externalObjects: {{}}\n  mainObjectFileID: 7400000\n  userData: \n  assetBundleName: \n  assetBundleVariant: \n",
            guid
        );
        Ok(Some(SidecarFile {
            extension: "anim.meta".to_string(),
            content: meta.into_bytes(),
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::*;

    fn sample_clip() -> AnimationClip {
        AnimationClip {
            schema: "ai-animator-clip-v1".to_string(),
            id: "c_test1".to_string(),
            name: "walk".to_string(),
            duration: 1.0,
            fps: 30,
            is_loop: true,
            rotation_order: "ZXY".to_string(),
            curves: vec![Curve {
                bone_path: "Hips".to_string(),
                property: CurveProperty::Position,
                axis: Axis::Y,
                keyframes: vec![
                    Keyframe { t: 0.0, v: 0.95, ti: 0.0, to: 0.0 },
                    Keyframe { t: 1.0, v: 0.95, ti: 0.0, to: 0.0 },
                ],
            }],
            events: vec![],
            _passthrough: None,
            metadata: ClipMetadata {
                description: "Test".to_string(),
                created_by: CreatedBy::Generate,
                source_prompt: None,
                parent_clip: None,
                created_at: "2026-03-22T10:00:00Z".to_string(),
                backend: None,
            },
        }
    }

    #[test]
    fn test_unity_anim_format_extension() {
        let fmt = UnityAnimFormat;
        assert_eq!(fmt.extension(), "anim");
    }

    #[test]
    fn test_unity_anim_format_serialize() {
        let fmt = UnityAnimFormat;
        let clip = sample_clip();
        let bytes = fmt.serialize(&clip).unwrap();
        let text = String::from_utf8(bytes).unwrap();
        assert!(text.starts_with("%YAML 1.1"));
    }

    #[test]
    fn test_unity_anim_format_sidecar() {
        let fmt = UnityAnimFormat;
        let clip = sample_clip();
        let sidecar = fmt.sidecar_content(&clip).unwrap();
        assert!(sidecar.is_some());
        let sc = sidecar.unwrap();
        assert_eq!(sc.extension, "anim.meta");
        let text = String::from_utf8(sc.content).unwrap();
        assert!(text.contains("guid:"));
        assert!(text.contains("NativeFormatImporter"));
    }
}
