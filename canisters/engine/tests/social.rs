use tpg_engine::social::SocialBook;

#[test]
fn comments_replies_and_a_replaced_poll_vote() {
    let mut book = SocialBook::default();
    let root = book.add_comment("m", "ada", "  hello  ", "", 10).unwrap();
    assert_eq!(root.body, "hello");
    assert!(book.add_comment("m", "bea", "", "", 11).is_err());
    let reply = book.add_comment("m", "bea", "back", &root.id, 12).unwrap();
    assert_eq!(reply.parent, root.id);
    let notes = book.notes_for("ada");
    assert_eq!(notes.len(), 1);
    assert_eq!(notes[0].kind, "REPLY");
    assert!(book.add_comment("m", "bea", "nope", "missing", 13).is_err());

    book.cast_vote("m", "ada", "a0");
    book.cast_vote("m", "ada", "a1");
    book.cast_vote("m", "bea", "a0");
    let tally = book.tally("m", &["a0".into(), "a1".into()]);
    assert_eq!(tally, vec![("a0".into(), 1), ("a1".into(), 1)]);
}

#[test]
fn follows_bookmarks_notes_flags_and_disputes() {
    let mut book = SocialBook::default();
    assert!(book.set_follow("ada", "bea", true));
    assert!(book.set_follow("ada", "bea", true));
    assert!(!book.set_follow("ada", "bea", false));
    assert!(book.set_follow("ada", "topic:culture", true));
    assert_eq!(book.following("ada"), vec!["topic:culture".to_string()]);

    assert!(book.toggle_bookmark("ada", "m"));
    assert!(!book.toggle_bookmark("ada", "m"));
    assert!(book.bookmarks("ada").is_empty());

    book.push_note("ada", "TRADE", "Filled", "10 TP", "/market/m", 20);
    book.push_note("ada", "RESOLUTION", "Resolved", "YES", "/market/m", 21);
    assert_eq!(book.unread("ada"), 2);
    assert_eq!(book.mark_read("ada", ""), 2);
    assert_eq!(book.unread("ada"), 0);

    book.file_flag("ada", "m", "criteria").unwrap();
    assert!(book.file_flag("ada", "m", "abuse").unwrap_err().contains("already"));
    book.file_flag("bea", "m", "duplicate").unwrap();
    assert!(book.file_dispute("ada", "m", "too short").is_err());
    book.file_dispute("ada", "m", "The source does not match the criteria.").unwrap();
    assert!(book.file_dispute("ada", "m", "The source does not match the criteria.").is_err());
}
