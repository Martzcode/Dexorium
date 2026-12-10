//! Reference database adapters (SQLite, FTS5).

mod abilities;
mod dataset;
mod items;
mod locations;
mod moves;
mod repository;
mod search;
mod types;

pub use repository::{REFERENCE_SCHEMA, SqliteSpeciesRepository};

#[cfg(test)]
mod tests {
    use pdx_app::SpeciesRepository;
    use pdx_domain::{
        SortCriterion, SortDirection, SpeciesFlags, SpeciesListQuery, SpeciesSortField,
        SpeciesStat, StatRange, TypeMatchMode,
    };

    use super::SqliteSpeciesRepository;

    fn repository() -> SqliteSpeciesRepository {
        SqliteSpeciesRepository::from_fixture().expect("fixture database should build")
    }

    fn list_query() -> SpeciesListQuery {
        SpeciesListQuery {
            lang: "en".to_owned(),
            limit: 100,
            ..SpeciesListQuery::default()
        }
    }

    fn seed_pokedex(repository: &SqliteSpeciesRepository) {
        // Species 6, 1 and 4 appear in a toy regional dex, in reverse national order.
        repository
            .connection
            .execute_batch(
                "INSERT INTO pokedex (id, slug, region_slug, is_main_series) VALUES (1, 'toy', 'kanto', 1);
                 INSERT INTO pokedex_entry (pokedex_id, species_id, entry_number)
                 SELECT 1, id, CASE national_dex_number WHEN 6 THEN 1 WHEN 4 THEN 2 ELSE 3 END
                   FROM species WHERE national_dex_number IN (1, 4, 6);",
            )
            .expect("regional dex should seed");
    }

    #[test]
    fn regional_pokedex_filters_and_orders_by_entry_number() {
        let repository = repository();
        seed_pokedex(&repository);

        let page = repository
            .list_species(&SpeciesListQuery {
                pokedex: Some("toy".to_owned()),
                ..list_query()
            })
            .expect("regional list should succeed");

        let numbers: Vec<_> = page
            .items
            .iter()
            .map(|item| item.national_dex_number)
            .collect();
        assert_eq!(numbers, vec![6, 4, 1]);
        assert_eq!(page.total, 3);
        assert_eq!(page.items[0].regional_number, Some(1));
        assert_eq!(page.items[2].regional_number, Some(3));
    }

    #[test]
    fn regional_number_tells_whether_a_species_is_in_a_pokedex() {
        let repository = repository();
        seed_pokedex(&repository);

        // Species 6 is entry 1 of the toy dex; species 25 is not part of it.
        assert_eq!(
            repository.regional_number(6, "toy").expect("lookup"),
            Some(1)
        );
        assert_eq!(repository.regional_number(25, "toy").expect("lookup"), None);
        assert_eq!(
            repository.regional_number(6, "nowhere").expect("lookup"),
            None
        );
    }

    #[test]
    fn unknown_pokedex_returns_no_species() {
        let repository = repository();

        let page = repository
            .list_species(&SpeciesListQuery {
                pokedex: Some("nowhere".to_owned()),
                ..list_query()
            })
            .expect("list should succeed");

        assert_eq!(page.total, 0);
    }

    #[test]
    fn lists_available_pokedexes() {
        let repository = repository();
        assert!(repository.list_pokedexes().expect("list").is_empty());

        seed_pokedex(&repository);
        let pokedexes = repository.list_pokedexes().expect("list");

        assert_eq!(pokedexes.len(), 1);
        assert_eq!(pokedexes[0].slug, "toy");
        assert_eq!(pokedexes[0].entry_count, 3);
    }

    #[test]
    fn empty_query_lists_every_species_in_dex_order() {
        let repository = repository();

        let results = repository
            .search_species("", "en", 100)
            .expect("search should succeed");

        assert_eq!(results.len(), 31);
        assert_eq!(results[0].national_dex_number, 1);
        assert_eq!(results[31 - 1].national_dex_number, 448);
    }

    #[test]
    fn respects_the_limit() {
        let repository = repository();

        let results = repository
            .search_species("", "en", 5)
            .expect("search should succeed");

        assert_eq!(results.len(), 5);
    }

    #[test]
    fn prefix_search_matches_a_localized_name() {
        let repository = repository();

        let results = repository
            .search_species("pika", "fr", 10)
            .expect("search should succeed");

        assert!(results.iter().any(|species| species.name == "Pikachu"));
    }

    #[test]
    fn search_ignores_accents() {
        let repository = repository();

        let results = repository
            .search_species("evoli", "fr", 10)
            .expect("search should succeed");

        assert!(results.iter().any(|species| species.name == "Évoli"));
    }

    #[test]
    fn search_matches_english_names_in_french_mode() {
        let repository = repository();

        let results = repository
            .search_species("charizard", "fr", 10)
            .expect("search should succeed");

        assert!(results.iter().any(|species| species.name == "Dracaufeu"));
    }

    #[test]
    fn search_matches_national_numbers() {
        let repository = repository();

        let results = repository
            .search_species("448", "en", 10)
            .expect("search should succeed");

        assert_eq!(results.len(), 1);
        assert_eq!(results[0].name, "Lucario");
    }

    #[test]
    fn search_ignores_fts_operators() {
        let repository = repository();

        let results = repository
            .search_species("NOT OR NEAR", "en", 10)
            .expect("search should not fail on operator keywords");

        assert!(results.is_empty());
    }

    #[test]
    fn detail_returns_stats_and_types() {
        let repository = repository();

        let detail = repository
            .species_detail(6, "fr")
            .expect("detail should succeed")
            .expect("charizard should exist");

        assert_eq!(detail.name, "Dracaufeu");
        assert_eq!(detail.types, vec!["fire", "flying"]);
        assert_eq!(detail.stats.attack, 84);
        assert_eq!(detail.bst, 534);
        assert_eq!(detail.height_dm, 17);
        assert_eq!(detail.weight_hg, 905);
        assert!(!detail.is_legendary);
    }

    #[test]
    fn detail_returns_none_for_unknown_ids() {
        let repository = repository();

        assert!(
            repository
                .species_detail(9_999, "en")
                .expect("detail should succeed")
                .is_none()
        );
    }

    #[test]
    fn list_paginates_and_reports_the_total() {
        let repository = repository();

        let first = repository
            .list_species(&SpeciesListQuery {
                limit: 10,
                ..list_query()
            })
            .expect("list should succeed");
        assert_eq!(first.total, 31);
        assert_eq!(first.items.len(), 10);
        assert_eq!(first.items[0].national_dex_number, 1);

        let last = repository
            .list_species(&SpeciesListQuery {
                offset: 30,
                limit: 10,
                ..list_query()
            })
            .expect("list should succeed");
        assert_eq!(last.total, 31);
        assert_eq!(last.items.len(), 1);
        assert_eq!(last.items[0].national_dex_number, 448);
    }

    #[test]
    fn list_filters_by_generation() {
        let repository = repository();

        let page = repository
            .list_species(&SpeciesListQuery {
                generations: vec![4],
                ..list_query()
            })
            .expect("list should succeed");

        assert!(page.total >= 2);
        assert!(page.items.iter().any(|species| species.name == "Lucario"));
        assert!(page.items.iter().any(|species| species.name == "Garchomp"));
    }

    #[test]
    fn type_filter_any_matches_at_least_one_type() {
        let repository = repository();

        let page = repository
            .list_species(&SpeciesListQuery {
                types: vec!["fire".to_owned()],
                type_match: TypeMatchMode::Any,
                ..list_query()
            })
            .expect("list should succeed");

        assert!(
            page.items
                .iter()
                .all(|species| species.types.contains(&"fire".to_owned()))
        );
        assert!(page.items.iter().any(|species| species.name == "Charizard"));
        assert!(
            page.items
                .iter()
                .any(|species| species.name == "Charmander")
        );
    }

    #[test]
    fn type_filter_exact_matches_the_full_type_set() {
        let repository = repository();

        let page = repository
            .list_species(&SpeciesListQuery {
                types: vec!["fire".to_owned(), "flying".to_owned()],
                type_match: TypeMatchMode::Exact,
                ..list_query()
            })
            .expect("list should succeed");

        assert_eq!(page.total, 1);
        assert_eq!(page.items[0].name, "Charizard");
    }

    #[test]
    fn type_filter_mono_excludes_dual_types() {
        let repository = repository();

        let page = repository
            .list_species(&SpeciesListQuery {
                types: vec!["fire".to_owned()],
                type_match: TypeMatchMode::Mono,
                ..list_query()
            })
            .expect("list should succeed");

        assert!(page.items.iter().all(|species| species.types.len() == 1));
        assert!(
            page.items
                .iter()
                .any(|species| species.name == "Charmander")
        );
        assert!(!page.items.iter().any(|species| species.name == "Charizard"));
    }

    #[test]
    fn stat_range_filters_on_bst() {
        let repository = repository();

        let page = repository
            .list_species(&SpeciesListQuery {
                stat_ranges: vec![StatRange {
                    stat: SpeciesStat::Bst,
                    min: Some(600),
                    max: None,
                }],
                ..list_query()
            })
            .expect("list should succeed");

        assert!(page.total >= 1);
        assert!(page.items.iter().all(|species| species.bst >= 600));
    }

    #[test]
    fn flag_filter_returns_legendaries_and_mythicals() {
        let repository = repository();

        let legendaries = repository
            .list_species(&SpeciesListQuery {
                flags: SpeciesFlags {
                    legendary: true,
                    ..SpeciesFlags::default()
                },
                ..list_query()
            })
            .expect("list should succeed");
        assert_eq!(legendaries.total, 1);
        assert_eq!(legendaries.items[0].name, "Mewtwo");

        let mythicals = repository
            .list_species(&SpeciesListQuery {
                flags: SpeciesFlags {
                    mythical: true,
                    ..SpeciesFlags::default()
                },
                ..list_query()
            })
            .expect("list should succeed");
        assert_eq!(mythicals.total, 1);
        assert_eq!(mythicals.items[0].name, "Mew");

        let either = repository
            .list_species(&SpeciesListQuery {
                flags: SpeciesFlags {
                    legendary: true,
                    mythical: true,
                    ..SpeciesFlags::default()
                },
                ..list_query()
            })
            .expect("list should succeed");
        assert_eq!(either.total, 2);
    }

    #[test]
    fn sorts_by_bst_descending() {
        let repository = repository();

        let page = repository
            .list_species(&SpeciesListQuery {
                sort: vec![SortCriterion {
                    field: SpeciesSortField::Bst,
                    direction: SortDirection::Desc,
                }],
                limit: 5,
                ..list_query()
            })
            .expect("list should succeed");

        assert_eq!(page.items[0].name, "Mewtwo");
        assert!(page.items.windows(2).all(|pair| pair[0].bst >= pair[1].bst));
    }

    #[test]
    fn sorts_by_localized_name_ascending() {
        let repository = repository();

        let page = repository
            .list_species(&SpeciesListQuery {
                sort: vec![SortCriterion {
                    field: SpeciesSortField::Name,
                    direction: SortDirection::Asc,
                }],
                ..list_query()
            })
            .expect("list should succeed");

        assert_eq!(page.items[0].name, "Blastoise");
    }

    #[test]
    fn combines_search_with_filters() {
        let repository = repository();

        let page = repository
            .list_species(&SpeciesListQuery {
                search: Some("char".to_owned()),
                generations: vec![1],
                ..list_query()
            })
            .expect("list should succeed");

        assert_eq!(page.total, 3);
        assert!(
            page.items
                .iter()
                .all(|species| species.name.starts_with("Char"))
        );
    }

    #[test]
    fn returns_an_empty_page_when_the_search_has_no_token() {
        let repository = repository();

        let page = repository
            .list_species(&SpeciesListQuery {
                search: Some("!!!".to_owned()),
                ..list_query()
            })
            .expect("list should succeed");

        assert_eq!(page.total, 0);
        assert!(page.items.is_empty());
    }

    /// Smoke test for the generated dataset. It only runs when
    /// `src-tauri/resources/reference.db` exists, so CI (which does not build
    /// the dataset) still passes.
    #[test]
    fn opens_the_generated_reference_database_when_present() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("resources")
            .join("reference.db");
        if !path.is_file() {
            return;
        }

        let repository =
            SqliteSpeciesRepository::open(&path).expect("generated database should open");

        let results = repository
            .search_species("", "fr", 2_000)
            .expect("search should succeed");
        assert_eq!(results.len(), 1_025);
        assert_eq!(results[0].national_dex_number, 1);

        let detail = repository
            .species_detail(6, "fr")
            .expect("detail should succeed")
            .expect("charizard should exist");
        assert_eq!(detail.name, "Dracaufeu");
        assert_eq!(detail.bst, 534);
        assert_eq!(detail.types, vec!["fire".to_owned(), "flying".to_owned()]);

        let bulbasaur = repository
            .pokemon_detail(1, None, "fr", Some(9))
            .expect("detail should succeed")
            .expect("bulbasaur should exist");
        assert_eq!(bulbasaur.form.ev_yield.sp_atk, 1);
        assert_eq!(bulbasaur.form.ev_yield.bst(), 1);

        assert!(
            repository
                .search_species("dracaufeu", "fr", 10)
                .expect("search should succeed")
                .iter()
                .any(|species| species.national_dex_number == 6)
        );
        assert!(
            repository
                .search_species("evoli", "fr", 10)
                .expect("search should succeed")
                .iter()
                .any(|species| species.national_dex_number == 133)
        );

        let first_page = repository
            .list_species(&SpeciesListQuery {
                lang: "fr".to_owned(),
                limit: 20,
                ..SpeciesListQuery::default()
            })
            .expect("list should succeed");
        assert_eq!(first_page.total, 1_025);
        assert_eq!(first_page.items.len(), 20);
        assert_eq!(first_page.items[0].national_dex_number, 1);

        let kanto = repository
            .list_species(&SpeciesListQuery {
                lang: "fr".to_owned(),
                generations: vec![1],
                limit: 500,
                ..SpeciesListQuery::default()
            })
            .expect("list should succeed");
        assert_eq!(kanto.total, 151);

        let monster = repository
            .list_species(&SpeciesListQuery {
                lang: "fr".to_owned(),
                egg_groups: vec!["monster".to_owned()],
                limit: 500,
                ..SpeciesListQuery::default()
            })
            .expect("list should succeed");
        assert!(monster.total > 0);
        assert!(
            monster
                .items
                .iter()
                .any(|species| species.national_dex_number == 1)
        );
        assert!(
            monster
                .items
                .iter()
                .all(|species| species.national_dex_number != 10)
        );

        let monster_or_dragon = repository
            .list_species(&SpeciesListQuery {
                lang: "fr".to_owned(),
                egg_groups: vec!["monster".to_owned(), "dragon".to_owned()],
                limit: 500,
                ..SpeciesListQuery::default()
            })
            .expect("list should succeed");
        assert!(monster_or_dragon.total >= monster.total);

        let fire = repository
            .list_species(&SpeciesListQuery {
                lang: "fr".to_owned(),
                types: vec!["fire".to_owned()],
                limit: 500,
                ..SpeciesListQuery::default()
            })
            .expect("list should succeed");
        assert!(fire.total > 0);
        assert!(
            fire.items
                .iter()
                .all(|species| species.types.contains(&"fire".to_owned()))
        );

        let fire_flying = repository
            .list_species(&SpeciesListQuery {
                lang: "fr".to_owned(),
                types: vec!["fire".to_owned(), "flying".to_owned()],
                type_match: TypeMatchMode::Exact,
                limit: 500,
                ..SpeciesListQuery::default()
            })
            .expect("list should succeed");
        assert!(fire_flying.total >= 1);
        assert!(
            fire_flying
                .items
                .iter()
                .all(|species| species.types.len() == 2)
        );
        assert!(
            fire_flying
                .items
                .iter()
                .any(|species| species.national_dex_number == 6)
        );

        let strongest = repository
            .list_species(&SpeciesListQuery {
                lang: "fr".to_owned(),
                sort: vec![SortCriterion {
                    field: SpeciesSortField::Bst,
                    direction: SortDirection::Desc,
                }],
                limit: 5,
                ..SpeciesListQuery::default()
            })
            .expect("list should succeed");
        assert_eq!(strongest.items.len(), 5);
        assert!(
            strongest
                .items
                .windows(2)
                .all(|pair| pair[0].bst >= pair[1].bst)
        );
    }

    #[test]
    fn pokemon_detail_falls_back_to_the_default_form_in_the_fixture() {
        let repository = repository();

        let detail = repository
            .pokemon_detail(6, Some(9_999), "fr", Some(9))
            .expect("detail should succeed")
            .expect("charizard should exist");

        assert_eq!(detail.name, "Dracaufeu");
        assert_eq!(detail.form.id, detail.species_id);
        assert!(detail.form.is_default);
        assert_eq!(detail.form.types, vec!["fire", "flying"]);
        assert_eq!(detail.form.stats.attack, 84);
        assert_eq!(detail.form.ev_yield.bst(), 0);
        assert_eq!(detail.forms.len(), 1);
        assert!(detail.abilities.is_empty());
        assert_eq!(detail.egg_groups, vec!["monster", "dragon"]);
        assert!(detail.flavor_texts.is_empty());
        assert!(detail.evolutions.is_empty());
        assert_eq!(detail.effectiveness_generation_id, 9);
    }

    #[test]
    fn pokemon_detail_returns_none_for_unknown_species() {
        let repository = repository();

        assert!(
            repository
                .pokemon_detail(9_999, None, "en", None)
                .expect("detail should succeed")
                .is_none()
        );
    }

    #[test]
    fn generated_database_exposes_a_complete_detail_payload() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("resources")
            .join("reference.db");
        if !path.is_file() {
            return;
        }

        let repository =
            SqliteSpeciesRepository::open(&path).expect("generated database should open");

        let detail = repository
            .pokemon_detail(6, None, "fr", Some(6))
            .expect("detail should succeed")
            .expect("charizard should exist");

        assert_eq!(detail.name, "Dracaufeu");
        assert_eq!(detail.national_dex_number, 6);
        assert!(detail.genus.is_some());
        assert_eq!(detail.form.types, vec!["fire", "flying"]);
        assert!(detail.forms.len() > 1);
        assert!(
            detail
                .forms
                .iter()
                .any(|form| form.slug == "charizard-mega-x" && form.is_mega)
        );

        assert!(!detail.abilities.is_empty());
        assert!(!detail.egg_groups.is_empty());
        assert!(!detail.flavor_texts.is_empty());
        assert!(
            detail
                .flavor_texts
                .iter()
                .all(|entry| !entry.text.is_empty() && entry.generation_id >= 1)
        );

        assert_eq!(detail.evolution_chain_id, Some(2));
        assert!(
            detail
                .evolutions
                .iter()
                .any(|step| step.to_national_dex_number == 6)
        );
        assert!(
            detail
                .evolutions
                .iter()
                .any(|step| step.from_species_id == Some(4))
        );

        let multiplier = |slug: &str| {
            detail
                .effectiveness
                .iter()
                .find(|entry| entry.attacking_type == slug)
                .map(|entry| entry.multiplier_percent)
                .unwrap_or(100)
        };
        assert_eq!(multiplier("rock"), 400);
        assert_eq!(multiplier("electric"), 200);
        assert_eq!(multiplier("ground"), 0);
        assert_eq!(multiplier("grass"), 25);

        let mega = detail
            .forms
            .iter()
            .find(|form| form.slug == "charizard-mega-x")
            .expect("mega charizard x should exist");
        let mega_detail = repository
            .pokemon_detail(6, Some(mega.id), "fr", Some(6))
            .expect("detail should succeed")
            .expect("mega charizard should exist");
        assert_eq!(mega_detail.form.id, mega.id);
        assert_eq!(mega_detail.form.types, vec!["fire", "dragon"]);
        assert_ne!(mega_detail.form.stats.attack, detail.form.stats.attack);
    }
}

#[cfg(test)]
mod catalog_tests {
    use std::path::PathBuf;

    use pdx_app::{AbilityRepository, MoveRepository, SearchRepository};
    use pdx_domain::{
        AbilityListQuery, MoveListQuery, MoveSortCriterion, MoveSortField, SortDirection,
    };

    use super::SqliteSpeciesRepository;

    fn generated_repository() -> Option<SqliteSpeciesRepository> {
        let path = generated_database_path()?;
        Some(SqliteSpeciesRepository::open(&path).expect("generated database should open"))
    }

    fn generated_database_path() -> Option<PathBuf> {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("resources")
            .join("reference.db");
        path.is_file().then_some(path)
    }

    #[test]
    fn default_learnset_skips_version_groups_with_only_train_moves() {
        let repository =
            SqliteSpeciesRepository::from_fixture().expect("fixture database should build");
        repository
            .connection
            .execute_batch(
                "PRAGMA foreign_keys = OFF;
                 INSERT INTO version_group (id, slug, generation_id, order_index) VALUES
                    (900, 'toy-main', 1, 900), (901, 'toy-champions', 1, 901);
                 INSERT INTO move_ (id, slug, generation_id, type_id, damage_class, target_slug)
                    VALUES (900, 'toy-move', 1, 1, 'status', 'user');
                 INSERT INTO form_move (form_id, move_id, version_group_id, method_slug, level)
                    VALUES (6, 900, 900, 'machine', 0), (6, 900, 900, 'egg', 0),
                           (6, 900, 901, 'train', 0);",
            )
            .expect("learnset should seed");

        let learnset = repository
            .learnset(6, "en", None)
            .expect("learnset should succeed");
        assert_eq!(
            learnset
                .version_group
                .as_ref()
                .map(|group| group.slug.as_str()),
            Some("toy-main")
        );
        assert!(learnset.entries.iter().any(|entry| entry.method == "egg"));
        // The train-only group stays available when picked explicitly.
        assert!(
            learnset
                .version_groups
                .iter()
                .any(|group| group.slug == "toy-champions")
        );

        let detail = repository
            .move_detail(900, "en")
            .expect("move detail should succeed")
            .expect("move should exist");
        assert_eq!(detail.learner_version_group.as_deref(), Some("toy-main"));
    }

    #[test]
    fn learnset_shows_the_move_values_of_the_selected_version_group() {
        let repository =
            SqliteSpeciesRepository::from_fixture().expect("fixture database should build");
        repository
            .connection
            .execute_batch(
                "PRAGMA foreign_keys = OFF;
                 INSERT INTO version_group (id, slug, generation_id, order_index) VALUES
                    (910, 'toy-old', 1, 910), (911, 'toy-mid', 1, 911), (912, 'toy-new', 1, 912);
                 INSERT INTO move_ (id, slug, generation_id, type_id, damage_class, power, accuracy, pp, target_slug)
                    VALUES (910, 'toy-bolt', 1, 1, 'special', 90, 100, 15, 'selected-pokemon');
                 INSERT INTO form_move (form_id, move_id, version_group_id, method_slug, level)
                    VALUES (6, 910, 910, 'machine', 0), (6, 910, 911, 'machine', 0),
                           (6, 910, 912, 'machine', 0);
                 -- Power was 80 before toy-mid, then 95 before toy-new; the type was 2 before toy-mid.
                 INSERT INTO move_past_value (move_id, version_group_id, power, accuracy, pp, type_id)
                    VALUES (910, 911, 80, NULL, NULL, 2), (910, 912, 95, NULL, 10, NULL);",
            )
            .expect("move should seed");

        let power_in = |group: &str| {
            let page = repository
                .learnset(6, "en", Some(group))
                .expect("learnset should succeed");
            let entry = page.entries.first().expect("one move").clone();
            (entry.power, entry.accuracy, entry.pp, entry.type_slug)
        };

        let (old_power, old_accuracy, old_pp, old_type) = power_in("toy-old");
        let (mid_power, _, mid_pp, mid_type) = power_in("toy-mid");
        let (new_power, new_accuracy, new_pp, new_type) = power_in("toy-new");

        assert_eq!(old_power, Some(80));
        assert_eq!(old_accuracy, Some(100));
        assert_eq!(old_pp, Some(10));
        assert_eq!(mid_power, Some(95));
        assert_eq!(mid_pp, Some(10));
        assert_eq!(new_power, Some(90));
        assert_eq!(new_accuracy, Some(100));
        assert_eq!(new_pp, Some(15));
        // Only the oldest group predates the type change.
        assert_ne!(old_type, mid_type);
        assert_eq!(mid_type, new_type);
    }

    #[test]
    fn pokemon_detail_applies_past_types_and_stats_for_the_requested_generation() {
        use pdx_app::SpeciesRepository;

        let repository =
            SqliteSpeciesRepository::from_fixture().expect("fixture database should build");
        let current = repository
            .pokemon_detail(6, None, "en", Some(9))
            .expect("detail should succeed")
            .expect("species should exist");
        let form_id = current.form.id;
        let current_types = current.form.types.clone();
        let current_stats = current.form.stats;

        repository
            .connection
            .execute_batch(&format!(
                "PRAGMA foreign_keys = OFF;
                 -- Normal only up to generation 5, with a lower Defense and the Special stat in gen 1.
                 INSERT INTO form_past_type (form_id, last_generation_id, slot, type_id)
                    VALUES ({form_id}, 5, 1, (SELECT id FROM poke_type WHERE slug = 'normal'));
                 INSERT INTO form_past_stat (form_id, last_generation_id, stat_slug, base_value)
                    VALUES ({form_id}, 5, 'defense', 11), ({form_id}, 1, 'special', 22);"
            ))
            .expect("past data should seed");

        let detail = |generation: u16| {
            repository
                .pokemon_detail(6, None, "en", Some(generation))
                .expect("detail should succeed")
                .expect("species should exist")
        };

        let latest = detail(9);
        assert_eq!(latest.form.types, current_types);
        assert_eq!(latest.form.stats, current_stats);

        let gen5 = detail(5);
        assert_eq!(gen5.form.types, vec!["normal".to_owned()]);
        assert_eq!(gen5.form.stats.defense, 11);
        assert_eq!(gen5.form.stats.sp_atk, current_stats.sp_atk);
        assert_eq!(gen5.form.bst, current.form.bst - current_stats.defense + 11);

        let gen1 = detail(1);
        assert_eq!(gen1.form.stats.defense, 11);
        assert_eq!(gen1.form.stats.sp_atk, 22);
        assert_eq!(gen1.form.stats.sp_def, 22);
    }

    #[test]
    fn generated_database_reports_historical_values_per_generation() {
        use pdx_app::SpeciesRepository;

        let Some(repository) = generated_repository() else {
            return;
        };
        let detail = |species: i64, generation: u16| {
            repository
                .pokemon_detail(species, None, "en", Some(generation))
                .expect("detail should succeed")
                .expect("species should exist")
        };

        // Pikachu: Defense 30 and Sp. Def 40 up to generation 5, then 40 and 50.
        let pikachu_v = detail(25, 5);
        let pikachu_vi = detail(25, 6);
        assert_eq!(
            (pikachu_v.form.stats.defense, pikachu_v.form.stats.sp_def),
            (30, 40)
        );
        assert_eq!(
            (pikachu_vi.form.stats.defense, pikachu_vi.form.stats.sp_def),
            (40, 50)
        );
        assert_eq!(pikachu_v.form.bst + 20, pikachu_vi.form.bst);

        // Magnemite was Electric only in generation 1, Electric/Steel afterwards.
        assert_eq!(detail(81, 1).form.types, vec!["electric".to_owned()]);
        assert_eq!(
            detail(81, 2).form.types,
            vec!["electric".to_owned(), "steel".to_owned()]
        );

        // Clefairy was Normal before the Fairy type of generation 6.
        assert_eq!(detail(35, 5).form.types, vec!["normal".to_owned()]);
        assert_eq!(detail(35, 6).form.types, vec!["fairy".to_owned()]);

        // Thunderbolt had 95 power before Pokémon X/Y, 90 since.
        let thunderbolt_power = |group: &str| {
            let form_id = detail(25, 9).form.id;
            repository
                .learnset(form_id, "en", Some(group))
                .expect("learnset should succeed")
                .entries
                .iter()
                .find(|entry| entry.slug == "thunderbolt")
                .and_then(|entry| entry.power)
        };
        assert_eq!(thunderbolt_power("black-2-white-2"), Some(95));
        assert_eq!(thunderbolt_power("x-y"), Some(90));
    }

    fn species_count(repository: &SqliteSpeciesRepository) -> i64 {
        repository
            .connection
            .query_row("SELECT count(*) FROM species", [], |row| row.get(0))
            .expect("species should be countable")
    }

    #[test]
    fn sql_console_reads_data_and_describes_the_schema() {
        let mut repository =
            SqliteSpeciesRepository::from_fixture().expect("fixture database should build");

        let result = repository
            .query_readonly("SELECT slug FROM species ORDER BY slug LIMIT 3;")
            .expect("select should work");
        assert_eq!(result.columns, vec!["slug".to_owned()]);
        assert_eq!(result.rows.len(), 3);
        assert!(!result.truncated);

        // A leading comment and a semicolon inside a string are both fine.
        assert!(repository.query_readonly("-- note\nSELECT ';'").is_ok());
        assert!(
            repository
                .query_readonly("PRAGMA table_info(species)")
                .is_ok()
        );
        assert!(
            repository
                .query_readonly("SELECT name FROM pragma_table_info('species')")
                .is_ok()
        );
    }

    #[test]
    fn sql_console_refuses_everything_that_changes_data_or_state() {
        let mut repository =
            SqliteSpeciesRepository::from_fixture().expect("fixture database should build");
        let before = species_count(&repository);

        for statement in [
            "DELETE FROM species",
            "WITH x AS (SELECT 1) DELETE FROM species",
            "UPDATE species SET slug = 'x'",
            "DROP TABLE species",
            "INSERT INTO generation (id, slug) VALUES (99, 'x')",
            "ATTACH DATABASE ':memory:' AS other",
            "PRAGMA case_sensitive_like = 1",
            "PRAGMA hard_heap_limit = 200000",
            "PRAGMA writable_schema = 1",
            "SELECT * FROM pragma_foreign_keys(0)",
            "SELECT 1; SELECT 2",
        ] {
            assert!(
                repository.query_readonly(statement).is_err(),
                "`{statement}` should be refused"
            );
        }

        assert_eq!(species_count(&repository), before);
    }

    #[test]
    fn sql_console_stops_a_query_that_never_ends() {
        let mut repository =
            SqliteSpeciesRepository::from_fixture().expect("fixture database should build");

        let started = std::time::Instant::now();
        let error = repository
            .query_readonly_within(
                "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) \
                 SELECT x FROM c WHERE x < 0",
                std::time::Duration::from_millis(200),
            )
            .expect_err("the query should be interrupted");

        assert!(started.elapsed() < std::time::Duration::from_secs(5));
        assert!(error.contains("stopped"), "unexpected message: {error}");
    }

    #[test]
    fn sql_console_refuses_oversized_values() {
        let mut repository =
            SqliteSpeciesRepository::from_fixture().expect("fixture database should build");

        assert!(
            repository
                .query_readonly("SELECT printf('%.*c', 900000000, 'x')")
                .is_err()
        );
        assert!(
            repository
                .query_readonly("SELECT zeroblob(900000000)")
                .is_err()
        );
    }

    #[test]
    fn sql_console_flags_truncated_results() {
        let mut repository =
            SqliteSpeciesRepository::from_fixture().expect("fixture database should build");

        let result = repository
            .query_readonly(
                "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 1000) \
                 SELECT x FROM c",
            )
            .expect("select should work");
        assert_eq!(result.rows.len(), 500);
        assert!(result.truncated);

        let exact = repository
            .query_readonly(
                "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 500) \
                 SELECT x FROM c",
            )
            .expect("select should work");
        assert_eq!(exact.rows.len(), 500);
        assert!(!exact.truncated);
    }

    #[test]
    fn sql_console_leaves_the_shared_connection_untouched() {
        use pdx_app::ItemRepository;

        let mut repository =
            SqliteSpeciesRepository::from_fixture().expect("fixture database should build");
        repository
            .connection
            .execute_batch(
                "INSERT INTO item (id, slug, cost, is_berry) VALUES (7, 'potion', 200, 0);",
            )
            .expect("item should seed");
        let length_before = repository
            .connection
            .limit(rusqlite::limits::Limit::SQLITE_LIMIT_LENGTH)
            .expect("limit should read");

        let _ = repository.query_readonly("PRAGMA case_sensitive_like = 1");
        let _ = repository.query_readonly("SELECT zeroblob(900000000)");
        let _ = repository.query_readonly("SELECT 1");

        let length_after = repository
            .connection
            .limit(rusqlite::limits::Limit::SQLITE_LIMIT_LENGTH)
            .expect("limit should read");
        assert_eq!(length_before, length_after);
        // Searches stay case-insensitive and the connection accepts writes again.
        assert_eq!(
            repository
                .list_items(Some("POTION"), None, "en", 10, 0)
                .expect("search should work")
                .len(),
            1
        );
        repository
            .connection
            .execute_batch("UPDATE item SET cost = 1 WHERE id = 7")
            .expect("writes should be allowed again outside the console");
    }

    #[test]
    fn item_and_location_searches_ignore_case_and_accents() {
        use pdx_app::{ItemRepository, LocationRepository};

        let repository =
            SqliteSpeciesRepository::from_fixture().expect("fixture database should build");
        repository
            .connection
            .execute_batch(
                "INSERT INTO item (id, slug, cost, is_berry) VALUES
                    (21, 'elixir', 0, 0), (22, 'x_y', 0, 0), (23, 'xzy', 0, 0);
                 INSERT INTO location (id, slug, region_slug) VALUES (31, 'sewers', 'unova');
                 INSERT INTO translation (entity_type, entity_id, lang, field, value) VALUES
                    ('item', 21, 'fr', 'name', 'Élixir'),
                    ('location', 31, 'fr', 'name', 'Égouts de Volucité');",
            )
            .expect("catalogue should seed");

        let items = |search: &str| {
            repository
                .list_items(Some(search), None, "fr", 10, 0)
                .expect("item search should work")
                .len()
        };
        // Whatever the case or the accents typed, the accented name is found.
        assert_eq!(items("Élixir"), 1);
        assert_eq!(items("élixir"), 1);
        assert_eq!(items("ELIXIR"), 1);
        assert_eq!(items("lixi"), 1);
        // The wildcards of the search text are plain characters.
        assert_eq!(items("x_y"), 1);
        assert_eq!(items("%"), 0);

        let hits = repository
            .search_items("élixir", "fr", 10)
            .expect("quick item search should work");
        assert_eq!(hits.len(), 1);

        let locations = |search: &str| {
            repository
                .list_locations(Some(search), "fr", 10, 0)
                .expect("location search should work")
                .len()
        };
        assert_eq!(locations("Égouts"), 1);
        assert_eq!(locations("egouts"), 1);
        assert_eq!(locations("volucite"), 1);
        assert_eq!(locations("zzz"), 0);
    }

    #[test]
    fn item_catalogue_lists_items_with_their_pocket() {
        use pdx_app::ItemRepository;

        let repository =
            SqliteSpeciesRepository::from_fixture().expect("fixture database should build");
        repository
            .connection
            .execute_batch(
                "INSERT INTO item_category (id, slug, pocket_slug) VALUES (1, 'healing', 'medicine');
                 INSERT INTO item (id, slug, category_id, cost, is_berry) VALUES (1, 'potion', 1, 200, 0);",
            )
            .expect("item should seed");

        let items = repository
            .list_items(None, None, "en", 10, 0)
            .expect("item list should succeed");
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].pocket_slug.as_deref(), Some("medicine"));

        let detail = repository
            .item_detail(1, "en")
            .expect("item detail should succeed")
            .expect("item should exist");
        assert_eq!(detail.pocket_slug.as_deref(), Some("medicine"));

        let hits = repository
            .search_items("potion", "en", 10)
            .expect("item search should succeed");
        assert_eq!(hits.len(), 1);
    }

    #[test]
    fn fixture_catalogues_are_queryable_but_empty() {
        let repository =
            SqliteSpeciesRepository::from_fixture().expect("fixture database should build");

        let moves = repository
            .list_moves(&MoveListQuery {
                lang: "en".to_owned(),
                limit: 50,
                ..MoveListQuery::default()
            })
            .expect("move catalogue should succeed");
        assert_eq!(moves.total, 0);
        assert!(moves.items.is_empty());

        let abilities = repository
            .list_abilities(&AbilityListQuery {
                lang: "en".to_owned(),
                limit: 50,
                ..AbilityListQuery::default()
            })
            .expect("ability catalogue should succeed");
        assert_eq!(abilities.total, 0);

        let learnset = repository
            .learnset(6, "en", None)
            .expect("learnset should succeed");
        assert!(learnset.entries.is_empty());
        assert!(learnset.version_group.is_none());

        assert!(
            repository
                .search_global("pikachu", "en", 10)
                .expect("search should succeed")
                .hits
                .iter()
                .all(|hit| hit.entity_type.as_str() != "move")
        );
    }

    #[test]
    fn generated_database_filters_and_sorts_moves() {
        let Some(repository) = generated_repository() else {
            return;
        };

        let all = repository
            .list_moves(&MoveListQuery {
                lang: "fr".to_owned(),
                limit: 20,
                ..MoveListQuery::default()
            })
            .expect("catalogue should succeed");
        assert!(all.total > 800, "expected the full move catalogue");
        assert_eq!(all.items.len(), 20);
        assert!(all.items.iter().all(|item| !item.name.is_empty()));

        let fire_specials = repository
            .list_moves(&MoveListQuery {
                lang: "fr".to_owned(),
                types: vec!["fire".to_owned()],
                damage_classes: vec!["special".to_owned()],
                sort: vec![MoveSortCriterion {
                    field: MoveSortField::Power,
                    direction: SortDirection::Desc,
                }],
                limit: 100,
                ..MoveListQuery::default()
            })
            .expect("filtered catalogue should succeed");
        assert!(fire_specials.total > 5);
        assert!(
            fire_specials
                .items
                .iter()
                .all(|item| item.type_slug == "fire" && item.damage_class == "special")
        );
        let powers: Vec<u16> = fire_specials
            .items
            .iter()
            .filter_map(|item| item.power)
            .collect();
        assert!(powers.windows(2).all(|pair| pair[0] >= pair[1]));

        let highest = fire_specials
            .items
            .first()
            .expect("at least one fire special move");
        assert_eq!(highest.power, Some(150));
        assert!(
            fire_specials
                .items
                .iter()
                .any(|item| item.slug == "blast-burn")
        );
    }

    #[test]
    fn generated_database_returns_flamethrower_detail_with_learners() {
        let Some(repository) = generated_repository() else {
            return;
        };

        let listed = repository
            .list_moves(&MoveListQuery {
                search: Some("flamme".to_owned()),
                lang: "fr".to_owned(),
                limit: 50,
                ..MoveListQuery::default()
            })
            .expect("search should succeed");
        let flamethrower = listed
            .items
            .iter()
            .find(|item| item.slug == "flamethrower")
            .expect("flamethrower should match the localized search");
        assert_eq!(flamethrower.name, "Lance-Flammes");

        let detail = repository
            .move_detail(flamethrower.id, "fr")
            .expect("detail should succeed")
            .expect("flamethrower should exist");
        assert_eq!(detail.type_slug, "fire");
        assert_eq!(detail.damage_class, "special");
        assert_eq!(detail.power, Some(90));
        assert_eq!(detail.pp, Some(15));
        assert!(detail.effect_short.is_some() || detail.description.is_some());
        assert!(detail.learner_version_group.is_some());
        assert!(!detail.learners.is_empty());
        assert!(
            detail
                .learners
                .iter()
                .any(|learner| learner.national_dex_number == 6)
        );
        assert!(
            detail
                .learners
                .iter()
                .all(|learner| !learner.methods.is_empty())
        );

        assert!(
            repository
                .move_detail(999_999, "fr")
                .expect("detail should succeed")
                .is_none()
        );
    }

    #[test]
    fn generated_database_labels_machine_moves_and_old_type_chart() {
        let Some(repository) = generated_repository() else {
            return;
        };

        let (machine_rows, unlabelled): (i64, i64) = repository
            .connection
            .query_row(
                "SELECT COUNT(*), SUM(machine_slug IS NULL) FROM form_move WHERE method_slug = 'machine'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("machine rows should count");
        assert!(machine_rows > 0);
        // Only a few moves taught by machines have no machine entry in the source data.
        assert!(
            unlabelled * 10 < machine_rows,
            "{unlabelled} of {machine_rows} unlabelled"
        );

        let steel_resists = |attacker: &str, generation: i64| -> i64 {
            repository
                .connection
                .query_row(
                    "SELECT te.multiplier_x100 FROM type_efficacy te
                       JOIN poke_type a ON a.id = te.attacking_type
                       JOIN poke_type d ON d.id = te.defending_type
                      WHERE a.slug = ?1 AND d.slug = 'steel' AND te.generation_id = ?2",
                    rusqlite::params![attacker, generation],
                    |row| row.get(0),
                )
                .expect("efficacy should exist")
        };
        for generation in 2..=4 {
            assert_eq!(steel_resists("ghost", generation), 50);
            assert_eq!(steel_resists("dark", generation), 50);
        }
        assert_eq!(steel_resists("ghost", 6), 100);
    }

    #[test]
    fn generated_database_exposes_charizard_learnset_per_version_group() {
        let Some(repository) = generated_repository() else {
            return;
        };

        let detail = pdx_app::pokemon_detail(&repository, 6, None, "fr", Some(9))
            .expect("detail should succeed")
            .expect("charizard should exist");
        let form_id = detail.form.id;

        let learnset = repository
            .learnset(form_id, "fr", None)
            .expect("learnset should succeed");
        assert!(learnset.version_group.is_some());
        assert!(learnset.version_groups.len() > 5);
        assert!(learnset.total > 50);
        assert!(
            learnset
                .entries
                .iter()
                .any(|entry| entry.slug == "flamethrower")
        );
        assert!(
            learnset
                .version_groups
                .windows(2)
                .all(|pair| pair[0].order_index >= pair[1].order_index)
        );

        let selected = learnset
            .version_group
            .as_ref()
            .expect("a version group should be selected");
        // The default is the latest game with real learnset data, not a `train`-only group.
        assert_ne!(selected.slug, "champions");
        assert!(learnset.entries.iter().any(|entry| entry.method == "egg"));
        assert!(
            learnset
                .version_groups
                .iter()
                .any(|group| group.slug == "champions")
        );

        let older = &learnset.version_groups[learnset.version_groups.len() - 1];
        let old_learnset = repository
            .learnset(form_id, "fr", Some(&older.slug))
            .expect("learnset should succeed");
        assert_eq!(
            old_learnset
                .version_group
                .as_ref()
                .expect("a version group should be selected")
                .slug,
            older.slug
        );

        let unknown = repository
            .learnset(form_id, "fr", Some("not-a-version-group"))
            .expect("learnset should succeed");
        assert_eq!(
            unknown
                .version_group
                .as_ref()
                .expect("fallback version group")
                .slug,
            selected.slug
        );

        let empty = repository
            .learnset(999_999, "fr", None)
            .expect("learnset should succeed");
        assert!(empty.entries.is_empty());
        assert!(empty.version_groups.is_empty());
    }

    #[test]
    fn generated_database_lists_abilities_and_their_holders() {
        let Some(repository) = generated_repository() else {
            return;
        };

        let page = repository
            .list_abilities(&AbilityListQuery {
                lang: "fr".to_owned(),
                limit: 500,
                ..AbilityListQuery::default()
            })
            .expect("catalogue should succeed");
        assert!(page.total > 300);
        let names: Vec<&str> = page.items.iter().map(|item| item.name.as_str()).collect();
        let mut sorted = names.clone();
        sorted.sort_by_key(|name| name.to_lowercase());
        assert_eq!(names, sorted, "abilities are sorted by localized name");

        let blaze = page
            .items
            .iter()
            .find(|item| item.slug == "blaze")
            .expect("blaze should exist");
        assert!(blaze.holder_count >= 15);

        let detail = repository
            .ability_detail(blaze.id, "fr")
            .expect("detail should succeed")
            .expect("blaze should exist");
        assert_eq!(detail.name, "Brasier");
        assert!(detail.effect_short.is_some());
        assert!(!detail.holders.is_empty());
        assert!(
            detail
                .holders
                .iter()
                .any(|holder| holder.national_dex_number == 6)
        );
        assert!(
            detail
                .holders
                .windows(2)
                .all(|pair| { pair[0].national_dex_number <= pair[1].national_dex_number })
        );

        let filtered = repository
            .list_abilities(&AbilityListQuery {
                search: Some("brasier".to_owned()),
                lang: "fr".to_owned(),
                limit: 20,
                ..AbilityListQuery::default()
            })
            .expect("search should succeed");
        assert!(filtered.items.iter().any(|item| item.slug == "blaze"));
    }

    #[test]
    fn generated_database_searches_across_entities_and_tolerates_typos() {
        let Some(repository) = generated_repository() else {
            return;
        };

        let prefix = repository
            .search_global("pikach", "fr", 10)
            .expect("search should succeed");
        let pikachu = prefix
            .hits
            .iter()
            .find(|hit| hit.entity_type.as_str() == "species")
            .expect("pikachu should be found");
        assert_eq!(pikachu.slug, "pikachu");
        assert!(pikachu.subtitle.contains("#0025"));

        let typo = repository
            .search_global("pikatchu", "fr", 10)
            .expect("search should succeed");
        assert!(
            typo.hits
                .iter()
                .any(|hit| hit.entity_type.as_str() == "species" && hit.slug == "pikachu")
        );

        let flamethrower = repository
            .search_global("lance-flamme", "fr", 10)
            .expect("search should succeed");
        assert!(
            flamethrower
                .hits
                .iter()
                .any(|hit| hit.entity_type.as_str() == "move" && hit.slug == "flamethrower")
        );

        let blaze = repository
            .search_global("brasier", "fr", 10)
            .expect("search should succeed");
        assert!(
            blaze
                .hits
                .iter()
                .any(|hit| hit.entity_type.as_str() == "ability" && hit.slug == "blaze")
        );

        assert!(
            repository
                .search_global("   ", "fr", 10)
                .expect("search should succeed")
                .hits
                .is_empty()
        );
    }

    #[test]
    fn generated_database_supports_damage_class_filters() {
        let Some(repository) = generated_repository() else {
            return;
        };

        let status = repository
            .list_moves(&MoveListQuery {
                lang: "en".to_owned(),
                damage_classes: vec!["status".to_owned()],
                min_power: Some(10),
                limit: 50,
                ..MoveListQuery::default()
            })
            .expect("catalogue should succeed");
        assert_eq!(status.total, 0, "status moves never have power");
    }
}
