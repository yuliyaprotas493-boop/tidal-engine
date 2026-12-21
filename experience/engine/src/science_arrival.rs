//! 09 science: arrival statistics contract (CPU only, no GPU buffers).
//! Science scope = 6 species; experience scope = 9 species. The two are
//! different types with no conversion, so counts cannot be mixed by
//! accident. Missing numbers stay None (unknown), zero means measured
//! zero. Every value carries provenance. Conclusion on current evidence:
//! false-prosperity UNCONFIRMED — this module never upgrades it; only new
//! evidence reviewed outside the renderer can. 3104 is the first case.

pub const SCIENCE_SPECIES: u32 = 6;
pub const EXPERIENCE_SPECIES: u32 = 9;

#[derive(Clone, Debug, PartialEq)]
pub struct Provenanced<T> {
    pub value: Option<T>,          // None = unknown, not zero
    pub source: &'static str,      // e.g. "registry:tracks", "gate:run_all"
    pub confirmed: bool,
}

#[derive(Clone, Debug)]
pub struct ScienceArrival {
    pub subject_id: String,        // e.g. "3104", first case not only case
    pub species_scope: u32,        // must == SCIENCE_SPECIES
    pub tracks: Provenanced<u64>,
    pub detections: Provenanced<u64>,
    pub in_circle: Provenanced<u64>,
}

/// Experience-scope counts: deliberately a separate type, no From/Into.
#[derive(Clone, Debug)]
pub struct ExperienceCounts { pub species_scope: u32, pub shown: u64 }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Verdict { Unconfirmed, Invalid }

pub fn validate(a: &ScienceArrival) -> Result<Verdict, &'static str> {
    if a.species_scope != SCIENCE_SPECIES {
        return Err("scope mismatch: science is 6 species, experience 9 must not mix");
    }
    if a.subject_id.is_empty() { return Err("subject_id required"); }
    for p in [&a.tracks, &a.detections, &a.in_circle] {
        if p.value.is_some() && p.source.is_empty() {
            return Err("value without provenance");
        }
        if p.value.is_some() && !p.confirmed {
            return Err("unconfirmed value must stay unknown (None)");
        }
    }
    if let (Some(t), Some(d)) = (a.tracks.value, a.detections.value) {
        if d > t { return Err("detections exceed tracks"); }
    }
    // Evidence unchanged: never report confirmed from the experience layer.
    Ok(Verdict::Unconfirmed)
}

/// Display line for the arrival screen; unknown prints as unknown.
pub fn summary_line(a: &ScienceArrival) -> String {
    if let Err(e) = validate(a) { return format!("invalid science data: {e}"); }
    let f = |p: &Provenanced<u64>| match p.value {
        Some(v) => v.to_string(), None => "unknown".to_string(),
    };
    // "first case" labels 3104 only; other subjects must not inherit it.
    let first = if a.subject_id == "3104" { " (first case)" } else { "" };
    // in_circle counts points inside circles and may exceed tracks: no bound.
    format!("subject {}{} | science {} species | tracks {} | detections {} | in-circle {} | verdict: false-prosperity unconfirmed",
        a.subject_id, first, a.species_scope, f(&a.tracks), f(&a.detections), f(&a.in_circle))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn pv(v: Option<u64>) -> Provenanced<u64> {
        Provenanced { value: v, source: "registry", confirmed: v.is_some() }
    }
    fn base() -> ScienceArrival {
        ScienceArrival { subject_id: "3104".into(), species_scope: 6,
            tracks: pv(Some(409)), detections: pv(Some(283)), in_circle: pv(Some(5184)) }
    }
    #[test]
    fn real_counts_unconfirmed_verdict() {
        assert_eq!(validate(&base()), Ok(Verdict::Unconfirmed));
        assert!(summary_line(&base()).contains("unconfirmed"));
    }
    #[test]
    fn experience_scope_rejected() {
        let mut a = base(); a.species_scope = EXPERIENCE_SPECIES;
        assert!(validate(&a).is_err());
    }
    #[test]
    fn missing_is_unknown_not_zero() {
        let mut a = base(); a.detections = pv(None);
        assert_eq!(validate(&a), Ok(Verdict::Unconfirmed));
        assert!(summary_line(&a).contains("detections unknown"));
    }
    #[test]
    fn summary_validates_and_first_case_only_3104() {
        let mut a = base(); a.species_scope = 9;
        assert!(summary_line(&a).starts_with("invalid"));
        let mut b = base(); b.subject_id = "3105".into();
        assert!(!summary_line(&b).contains("first case"));
    }
    #[test]
    fn unconfirmed_or_sourceless_value_rejected() {
        let mut a = base();
        a.tracks = Provenanced { value: Some(1), source: "registry", confirmed: false };
        assert!(validate(&a).is_err());
        a.tracks = Provenanced { value: Some(1), source: "", confirmed: true };
        assert!(validate(&a).is_err());
        let mut b = base(); b.detections = pv(Some(9999));
        assert!(validate(&b).is_err());
    }
}
