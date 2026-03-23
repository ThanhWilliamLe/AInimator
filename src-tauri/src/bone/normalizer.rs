use std::collections::HashMap;

/// Normalize a bone name by stripping common prefixes/namespaces.
///
/// Handles conventions from:
/// - Mixamo: `mixamorig:LeftArm` → `LeftArm`
/// - Blender: `Armature|LeftArm` → `LeftArm`, `DEF-upper_arm.L` → `UpperArm.L`
/// - 3ds Max: `Bip001 L UpperArm` → `LeftUpperArm`
/// - Generic namespace: `Character:LeftArm` → `LeftArm`
pub fn normalize_bone_name(name: &str) -> String {
    let name = name.trim();

    // Mixamo prefix: `mixamorig:BoneName` or `mixamorig_BoneName`
    if let Some(stripped) = name
        .strip_prefix("mixamorig:")
        .or_else(|| name.strip_prefix("mixamorig_"))
    {
        return stripped.to_string();
    }

    // Blender armature prefix: `Armature|BoneName`
    if let Some(pos) = name.find('|') {
        return name[pos + 1..].to_string();
    }

    // Blender DEF- prefix: `DEF-bone_name`
    if let Some(stripped) = name.strip_prefix("DEF-") {
        return format_blender_name(stripped);
    }

    // Generic colon namespace: `Namespace:BoneName`
    if let Some(pos) = name.rfind(':') {
        return name[pos + 1..].to_string();
    }

    // 3ds Max Bip prefix: `Bip001 L UpperArm` → `LeftUpperArm`
    if name.starts_with("Bip") {
        return format_biped_name(name);
    }

    name.to_string()
}

/// Convert Blender DEF- naming to standard form.
/// `upper_arm.L` → `UpperArm.L`
fn format_blender_name(name: &str) -> String {
    // Split off the side suffix (.L, .R)
    let (base, suffix) = if let Some(pos) = name.rfind('.') {
        let suf = &name[pos..];
        if suf == ".L" || suf == ".R" {
            (&name[..pos], suf)
        } else {
            (name, "")
        }
    } else {
        (name, "")
    };

    // Convert snake_case to PascalCase
    let pascal: String = base
        .split('_')
        .map(|word| {
            let mut chars = word.chars();
            match chars.next() {
                None => String::new(),
                Some(c) => c.to_uppercase().collect::<String>() + chars.as_str(),
            }
        })
        .collect();

    format!("{}{}", pascal, suffix)
}

/// Convert 3ds Max biped naming to standard form.
/// `Bip001 L UpperArm` → `LeftUpperArm`
fn format_biped_name(name: &str) -> String {
    let parts: Vec<&str> = name.split_whitespace().collect();
    if parts.len() < 2 {
        return name.to_string();
    }

    // Skip the "Bip001" prefix
    let rest = &parts[1..];

    let (side, bone_parts) = if rest.first() == Some(&"L") {
        ("Left", &rest[1..])
    } else if rest.first() == Some(&"R") {
        ("Right", &rest[1..])
    } else {
        ("", rest)
    };

    let bone_name: String = bone_parts.join("");
    format!("{}{}", side, bone_name)
}

/// Auto-map a set of bone names using the heuristic normalizer.
/// Returns a map of original → normalized name (only for names that changed).
pub fn map_bones_heuristic(bone_names: &[String]) -> HashMap<String, String> {
    let mut mapping = HashMap::new();
    for name in bone_names {
        let normalized = normalize_bone_name(name);
        if normalized != *name {
            mapping.insert(name.clone(), normalized);
        }
    }
    mapping
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_mixamo_prefix() {
        assert_eq!(normalize_bone_name("mixamorig:LeftArm"), "LeftArm");
        assert_eq!(normalize_bone_name("mixamorig:Hips"), "Hips");
        assert_eq!(normalize_bone_name("mixamorig_LeftArm"), "LeftArm");
    }

    #[test]
    fn test_blender_armature() {
        assert_eq!(normalize_bone_name("Armature|LeftArm"), "LeftArm");
        assert_eq!(normalize_bone_name("MyRig|Spine"), "Spine");
    }

    #[test]
    fn test_blender_def_prefix() {
        assert_eq!(normalize_bone_name("DEF-upper_arm.L"), "UpperArm.L");
        assert_eq!(normalize_bone_name("DEF-thigh.R"), "Thigh.R");
        assert_eq!(normalize_bone_name("DEF-spine"), "Spine");
    }

    #[test]
    fn test_3ds_max_biped() {
        assert_eq!(normalize_bone_name("Bip001 L UpperArm"), "LeftUpperArm");
        assert_eq!(normalize_bone_name("Bip001 R Calf"), "RightCalf");
        assert_eq!(normalize_bone_name("Bip001 Spine"), "Spine");
    }

    #[test]
    fn test_generic_namespace() {
        assert_eq!(normalize_bone_name("Character:LeftArm"), "LeftArm");
    }

    #[test]
    fn test_no_match_passthrough() {
        assert_eq!(normalize_bone_name("Hips"), "Hips");
        assert_eq!(normalize_bone_name("LeftUpperArm"), "LeftUpperArm");
        assert_eq!(normalize_bone_name("Spine"), "Spine");
    }

    #[test]
    fn test_map_bones_heuristic() {
        let names = vec![
            "mixamorig:Hips".to_string(),
            "mixamorig:Spine".to_string(),
            "Chest".to_string(), // already clean — should not appear in map
        ];
        let mapping = map_bones_heuristic(&names);
        assert_eq!(mapping.get("mixamorig:Hips"), Some(&"Hips".to_string()));
        assert_eq!(mapping.get("mixamorig:Spine"), Some(&"Spine".to_string()));
        assert!(!mapping.contains_key("Chest"));
    }
}
