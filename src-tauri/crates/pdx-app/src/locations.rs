use pdx_domain::{EncounterSummary, LocationDetail, LocationSummary, NatureSummary};

pub trait LocationRepository {
    fn list_locations(
        &self,
        search: Option<&str>,
        lang: &str,
        limit: u32,
        offset: u32,
    ) -> Result<Vec<LocationSummary>, String>;
    fn location_detail(&self, id: i64, lang: &str) -> Result<Option<LocationDetail>, String>;
    fn encounters_for_species(
        &self,
        species_id: i64,
        lang: &str,
    ) -> Result<Vec<EncounterSummary>, String>;
    fn list_natures(&self, lang: &str) -> Result<Vec<NatureSummary>, String>;
}

/// Page size used when the caller asks for none, and the most a caller may ask for.
const DEFAULT_PAGE_SIZE: u32 = 100;
const MAX_PAGE_SIZE: u32 = 2000;

pub fn list_locations(
    repository: &dyn LocationRepository,
    search: Option<&str>,
    lang: &str,
    limit: u32,
    offset: u32,
) -> Result<Vec<LocationSummary>, String> {
    let search = search
        .map(super::species::sanitize_query)
        .filter(|value| !value.is_empty());
    let limit = if limit == 0 {
        DEFAULT_PAGE_SIZE
    } else {
        limit.min(MAX_PAGE_SIZE)
    };
    repository.list_locations(
        search.as_deref(),
        super::species::normalize_language(lang),
        limit,
        offset,
    )
}

pub fn location_detail(
    repository: &dyn LocationRepository,
    id: i64,
    lang: &str,
) -> Result<Option<LocationDetail>, String> {
    if id <= 0 {
        return Ok(None);
    }
    repository.location_detail(id, super::species::normalize_language(lang))
}

pub fn encounters_for_species(
    repository: &dyn LocationRepository,
    species_id: i64,
    lang: &str,
) -> Result<Vec<EncounterSummary>, String> {
    if species_id <= 0 {
        return Ok(Vec::new());
    }
    repository.encounters_for_species(species_id, super::species::normalize_language(lang))
}

pub fn list_natures(
    repository: &dyn LocationRepository,
    lang: &str,
) -> Result<Vec<NatureSummary>, String> {
    repository.list_natures(super::species::normalize_language(lang))
}
