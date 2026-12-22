pub(crate) fn ecology_step_count(remainder: &mut f64, elapsed_s: f64) -> u32 {
    let ticks = *remainder + elapsed_s.clamp(0.0, 0.25) * 60.0;
    // Floating point frame timestamps may undershoot an exact tick by a few ulps.
    let whole = (ticks + 1e-9).floor() as u32;
    *remainder = (ticks - f64::from(whole)).max(0.0);
    whole
}

#[cfg(test)]
mod ecology_clock_tests {
    use super::ecology_step_count;

    #[test]
    fn refresh_rate_does_not_change_ecology_time() {
        for hz in [30, 60, 120] {
            let mut rem = 0.0;
            let mut total = 0;
            let mut prev = 0.0;
            for index in 1..=hz {
                let t = f64::from(index) * 1000.0 / f64::from(hz);
                total += ecology_step_count(&mut rem, (t - prev) / 1000.0);
                prev = t;
            }
            assert_eq!(total, 60);
        }
    }

    #[test]
    fn zero_elapsed_and_hidden_tab_backlog() {
        let mut rem = 0.5;
        for _ in 0..10 { assert_eq!(ecology_step_count(&mut rem, 0.0), 0); }
        assert_eq!(rem, 0.5);
        assert_eq!(ecology_step_count(&mut rem, 300.0), 15);
        assert_eq!(rem, 0.5);
    }
}
