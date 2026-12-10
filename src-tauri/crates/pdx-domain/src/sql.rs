use serde::Serialize;

/// Rows returned by the read-only SQL console.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SqlQueryResult {
    pub columns: Vec<String>,
    pub rows: Vec<Vec<String>>,
    /// True when rows were left out because of the row or output size limit.
    pub truncated: bool,
}
