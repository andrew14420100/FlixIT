"""Backend services package.

The trailer system is attached after the existing premium module registers its
routes, so trailer integration stays isolated from the rest of the app.
"""


def _install_trailer_registration_hook():
    try:
        import premium as premium_module
    except Exception:
        return

    current = getattr(premium_module, "register", None)
    if not current or getattr(current, "_flixit_trailer_hook", False):
        return

    original_register = current

    def register_with_trailers(app, db, get_current_user, get_current_admin, log_admin_action,
                               fetch_tmdb_data, enrich_items, notify):
        result = original_register(app, db, get_current_user, get_current_admin, log_admin_action,
                                   fetch_tmdb_data, enrich_items, notify)

        # Ads are registered here as well; the service is idempotent.
        try:
            from services.ads import register_ad_service
            register_ad_service(app, db, get_current_admin, log_admin_action)
        except Exception as exc:
            print(f"[ads] registration skipped: {exc}")

        from services.trailers import register_trailer_service

        trailer_resolver = register_trailer_service(
            app, db, get_current_admin, log_admin_action, fetch_tmdb_data,
        )

        try:
            from services.trailers.providers import ItalianWebTrailerProvider
            if trailer_resolver is not None and not any(
                getattr(provider, "name", "") == "italian_web"
                for provider in getattr(trailer_resolver, "providers", [])
            ):
                trailer_resolver.providers.insert(1, ItalianWebTrailerProvider())

            from services.trailers import queue_policy as trailer_queue_policy
            trailer_queue_policy.TRAILER_POLICY_VERSION = (
                "direct-multiprovider-web-v5-italian-provider-active"
            )
        except Exception:
            pass

        try:
            import logging as _logging
            from types import SimpleNamespace
            from services.video_playlist import register_video_playlist
            register_video_playlist(app, SimpleNamespace(db=db, fetch_tmdb_data=fetch_tmdb_data, logger=_logging.getLogger("video_playlist")), trailer_resolver)
        except Exception as exc:
            print(f"[video-playlist] registration skipped: {exc}")

        try:
            from services.performance_api import install_performance_api
            install_performance_api(app)
        except Exception as exc:
            print(f"[performance-api] registration skipped: {exc}")
        # Separate guards: a failure in the fast variant must not hide the
        # canonical route (and vice versa), otherwise the home gets a 404.
        try:
            from services.home_bootstrap import install_home_bootstrap
            install_home_bootstrap(app)
        except Exception as exc:
            print(f"[home-bootstrap] registration skipped: {exc}")
        try:
            from services.home_bootstrap_fast import install_home_bootstrap_fast
            install_home_bootstrap_fast(app)
        except Exception as exc:
            print(f"[home-bootstrap-fast] registration skipped: {exc}")
        return result

    register_with_trailers._flixit_trailer_hook = True
    register_with_trailers._original_register = original_register
    premium_module.register = register_with_trailers


_install_trailer_registration_hook()
