use nifty_tui::model::{format_indian, ChainTotals};
use nifty_tui::nse::{fetch_from_file, MockMarket, NseClient};
use nifty_tui::ui::resolve_column_widths;
use ratatui::layout::Constraint;
use std::path::Path;

#[test]
fn test_mock_market() {
    let mut market = MockMarket::new();
    let (spot1, expiry1, rows1) = market.next_snapshot();
    assert!(spot1 > 20000.0);
    assert_eq!(expiry1, "26-Nov-2026");
    assert_eq!(rows1.len(), 101);
    assert_eq!(rows1[0].strike, 22850.0);
    assert_eq!(rows1[100].strike, 27850.0);

    let totals = ChainTotals::compute(&rows1);
    assert!(totals.ce_oi > 0);
    assert!(totals.pe_oi > 0);
    assert!(totals.pcr > 0.0);

    let (spot2, _, rows2) = market.next_snapshot();
    assert_eq!(rows2.len(), 101);
    assert!(spot2 > 0.0);
}

#[test]
fn test_indian_formatting() {
    assert_eq!(format_indian(10080589), "1,00,80,589");
    assert_eq!(format_indian(289600), "2,89,600");
    assert_eq!(format_indian(-124735), "-1,24,735");
}

#[test]
fn test_fetch_from_sample_file() {
    let path = Path::new("tests/sample_nifty.json");
    let (spot, expiry, rows) = fetch_from_file(path).expect("fetch_from_file failed");
    assert_eq!(spot, 24155.8);
    assert_eq!(expiry, "28-Nov-2024");
    assert_eq!(rows.len(), 3);
    assert_eq!(rows[0].strike, 24100.0);
    assert_eq!(rows[1].strike, 24150.0);
    assert_eq!(rows[2].strike, 24200.0);

    let totals = ChainTotals::compute(&rows);
    assert_eq!(totals.ce_oi, 125000 + 185000 + 260000);
    assert_eq!(totals.pe_oi, 210000 + 178000 + 145000);
    assert!(totals.pcr > 0.0);
}

#[test]
fn test_fetch_from_real_nse_json() {
    let path = Path::new("nse_nifty.json");
    if path.exists() {
        let (spot, expiry, rows) = fetch_from_file(path).expect("failed to parse real nse_nifty.json");
        assert_eq!(spot, 25742.65);
        assert!(!expiry.is_empty());
        assert_eq!(rows.len(), 149);
        assert_eq!(rows[0].strike, 20850.0);
        assert_eq!(rows[rows.len() - 1].strike, 28250.0);

        let totals = ChainTotals::compute(&rows);
        assert!(totals.ce_oi > 0);
        assert!(totals.pe_oi > 0);
        assert!(totals.pcr > 0.0);
    }
}

#[test]
fn test_resolve_column_widths_responsive() {
    let constraints = vec![
        Constraint::Min(12),
        Constraint::Min(11),
        Constraint::Min(12),
        Constraint::Min(9),
        Constraint::Min(12),
        Constraint::Min(11),
        Constraint::Min(12),
    ];

    let widths_100 = resolve_column_widths(100, &constraints, 1);
    assert_eq!(widths_100.len(), 7);
    assert!(widths_100.iter().all(|&w| w >= 9));

    let widths_200 = resolve_column_widths(200, &constraints, 1);
    assert_eq!(widths_200.len(), 7);
    assert!(widths_200[0] > widths_100[0]);

    let widths_50 = resolve_column_widths(50, &constraints, 1);
    assert_eq!(widths_50.len(), 7);
    assert!(widths_50.iter().all(|&w| w >= 1));
}

#[tokio::test]
#[ignore]
async fn test_live_nse_fetch() {
    let client = NseClient::new().expect("NseClient creation failed");
    let init_res = client.init_session().await;
    println!("Session init: {:?}", init_res);
    match client.fetch_nifty().await {
        Ok((spot, expiry, rows)) => {
            println!("SUCCESS! Spot: {}, Expiry: {}, Rows: {}", spot, expiry, rows.len());
        }
        Err(e) => {
            println!("Status from fetch: {:?}", e);
        }
    }
}
