use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Bone {
    pub name: String,
    pub parent: Option<String>,
    pub path: String,
    pub rest_position: [f64; 3],
    pub rest_rotation: [f64; 4],
    pub children: Vec<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub mapped_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Skeleton {
    pub name: String,
    pub bone_count: usize,
    #[serde(rename = "type")]
    pub skeleton_type: SkeletonType,
    pub bones: Vec<Bone>,
    #[serde(default)]
    pub bone_mapping: HashMap<String, String>,
    #[serde(default)]
    pub valid_paths: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum SkeletonType {
    Humanoid,
    Generic,
    Mechanical,
}

/// Input data for building a skeleton: (name, parent, rest_position, rest_rotation)
pub type BoneInput = (String, Option<String>, [f64; 3], [f64; 4]);

impl Skeleton {
    /// Compute valid paths from the bone hierarchy.
    /// Each bone's `path` field is added to the valid paths set.
    pub fn compute_valid_paths(&mut self) {
        self.valid_paths = self.bones.iter().map(|b| b.path.clone()).collect();
        self.valid_paths.sort();
        self.valid_paths.dedup();
    }

    /// Build a simple skeleton from flat bone data (name + parent pairs).
    /// Computes paths and valid_paths automatically.
    pub fn from_bones(
        name: &str,
        skeleton_type: SkeletonType,
        bone_data: Vec<BoneInput>,
    ) -> Self {
        // Build parent→children map
        let mut children_map: HashMap<String, Vec<String>> = HashMap::new();
        for (bone_name, parent, _, _) in &bone_data {
            if let Some(p) = parent {
                children_map
                    .entry(p.clone())
                    .or_default()
                    .push(bone_name.clone());
            }
        }

        // Build path map
        let mut path_map: HashMap<String, String> = HashMap::new();
        // First pass: roots
        for (bone_name, parent, _, _) in &bone_data {
            if parent.is_none() {
                path_map.insert(bone_name.clone(), bone_name.clone());
            }
        }
        // Iteratively resolve paths (handles arbitrary depth)
        let mut changed = true;
        while changed {
            changed = false;
            for (bone_name, parent, _, _) in &bone_data {
                if path_map.contains_key(bone_name) {
                    continue;
                }
                if let Some(p) = parent {
                    if let Some(parent_path) = path_map.get(p).cloned() {
                        path_map.insert(bone_name.clone(), format!("{}/{}", parent_path, bone_name));
                        changed = true;
                    }
                }
            }
        }

        let bones: Vec<Bone> = bone_data
            .iter()
            .map(|(bone_name, parent, pos, rot)| Bone {
                name: bone_name.clone(),
                parent: parent.clone(),
                path: path_map
                    .get(bone_name)
                    .cloned()
                    .unwrap_or_else(|| bone_name.clone()),
                rest_position: *pos,
                rest_rotation: *rot,
                children: children_map
                    .get(bone_name)
                    .cloned()
                    .unwrap_or_default(),
                description: None,
                mapped_name: None,
            })
            .collect();

        let bone_count = bones.len();
        let mut skeleton = Skeleton {
            name: name.to_string(),
            bone_count,
            skeleton_type,
            bones,
            bone_mapping: HashMap::new(),
            valid_paths: Vec::new(),
        };
        skeleton.compute_valid_paths();
        skeleton
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_skeleton() -> Skeleton {
        Skeleton::from_bones(
            "TestRig",
            SkeletonType::Humanoid,
            vec![
                ("Hips".into(), None, [0.0, 0.95, 0.0], [0.0, 0.0, 0.0, 1.0]),
                ("Spine".into(), Some("Hips".into()), [0.0, 0.12, 0.0], [0.0, 0.0, 0.0, 1.0]),
                ("Chest".into(), Some("Spine".into()), [0.0, 0.15, 0.0], [0.0, 0.0, 0.0, 1.0]),
                ("LeftUpperArm".into(), Some("Chest".into()), [0.2, 0.0, 0.0], [0.0, 0.0, 0.0, 1.0]),
                ("RightUpperArm".into(), Some("Chest".into()), [-0.2, 0.0, 0.0], [0.0, 0.0, 0.0, 1.0]),
                ("LeftUpperLeg".into(), Some("Hips".into()), [0.1, -0.1, 0.0], [0.0, 0.0, 0.0, 1.0]),
                ("RightUpperLeg".into(), Some("Hips".into()), [-0.1, -0.1, 0.0], [0.0, 0.0, 0.0, 1.0]),
            ],
        )
    }

    #[test]
    fn test_serde_roundtrip() {
        let skeleton = sample_skeleton();
        let json = serde_json::to_string_pretty(&skeleton).unwrap();
        let deserialized: Skeleton = serde_json::from_str(&json).unwrap();
        assert_eq!(skeleton, deserialized);
    }

    #[test]
    fn test_valid_paths_computation() {
        let skeleton = sample_skeleton();
        assert!(skeleton.valid_paths.contains(&"Hips".to_string()));
        assert!(skeleton.valid_paths.contains(&"Hips/Spine".to_string()));
        assert!(skeleton.valid_paths.contains(&"Hips/Spine/Chest".to_string()));
        assert!(skeleton.valid_paths.contains(&"Hips/Spine/Chest/LeftUpperArm".to_string()));
        assert!(skeleton.valid_paths.contains(&"Hips/LeftUpperLeg".to_string()));
        assert_eq!(skeleton.valid_paths.len(), 7);
    }

    #[test]
    fn test_bone_count() {
        let skeleton = sample_skeleton();
        assert_eq!(skeleton.bone_count, 7);
    }

    #[test]
    fn test_children_populated() {
        let skeleton = sample_skeleton();
        let hips = skeleton.bones.iter().find(|b| b.name == "Hips").unwrap();
        assert!(hips.children.contains(&"Spine".to_string()));
        assert!(hips.children.contains(&"LeftUpperLeg".to_string()));
        assert!(hips.children.contains(&"RightUpperLeg".to_string()));
    }

    #[test]
    fn test_deep_hierarchy_paths() {
        let skeleton = Skeleton::from_bones(
            "Deep",
            SkeletonType::Generic,
            vec![
                ("A".into(), None, [0.0; 3], [0.0, 0.0, 0.0, 1.0]),
                ("B".into(), Some("A".into()), [0.0; 3], [0.0, 0.0, 0.0, 1.0]),
                ("C".into(), Some("B".into()), [0.0; 3], [0.0, 0.0, 0.0, 1.0]),
                ("D".into(), Some("C".into()), [0.0; 3], [0.0, 0.0, 0.0, 1.0]),
                ("E".into(), Some("D".into()), [0.0; 3], [0.0, 0.0, 0.0, 1.0]),
            ],
        );
        assert!(skeleton.valid_paths.contains(&"A/B/C/D/E".to_string()));
    }
}
