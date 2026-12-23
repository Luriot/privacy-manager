"""Broker catalog: searchable, filterable views over the engine's verified lists."""

from __future__ import annotations

import json
from functools import lru_cache

from fuck_data_brokers import addresses, laws, registry

from . import engine_adapter
from .jurisdictions import (
    CATEGORY_LABELS,
    PLACE_COUNTRIES,
    countries_of,
    coverage_places,
    registry_place,
    source_category,
)
from .models import Profile


@lru_cache(maxsize=1)
def _extras() -> dict[str, dict]:
    """Reviewed evidence and check dates that `usable` strips from the broker dictionary."""
    extras: dict[str, dict] = {}
    try:
        more = json.loads(registry.MORE_LIST.read_text(encoding='utf-8'))
        for entry in more.get('brokers', []):
            key = 'more-' + registry.name_key(entry.get('name', '')).replace(' ', '-')
            extras[key] = entry
        for key, entry in (more.get('regional') or {}).items():
            extras[key] = entry
    except (OSError, ValueError):
        pass
    try:
        platforms = json.loads(registry.APPS_LIST.read_text(encoding='utf-8'))
        for entry in platforms.get('platforms', []):
            key = 'app-' + registry.name_key(entry.get('name', '')).replace(' ', '-')
            extras[key] = entry
    except (OSError, ValueError):
        pass
    try:
        carriers = json.loads(registry.TEL_LIST.read_text(encoding='utf-8'))
        for entry in carriers.get('carriers', []):
            key = 'tel-' + registry.name_key(entry.get('name', '')).replace(' ', '-')
            extras[key] = entry
    except (OSError, ValueError):
        pass
    return extras


def _entry(key: str, broker: dict) -> dict:
    category = source_category(key, broker)
    coverage = coverage_places(broker)
    only = broker.get('only') if isinstance(broker.get('only'), list) else []
    countries = countries_of(coverage, fallback='United States' if category == 'government_registry' else 'Global')
    # A registry listing with no geographic restriction is eligible everywhere the engine has a route.
    jurisdictions = sorted(str(place) for place in only) if only else ['all']
    extra = _extras().get(key, {})
    rights_url = broker.get('rights_url', '') or ''
    form = addresses.form_url(broker)
    gdpr = bool(laws.covers('eu', broker, key) or laws.covers('spain', broker, key) or laws.covers('austria', broker, key))
    ccpa = bool(laws.covers('california', broker, key))
    methods = []
    if broker.get('email'):
        methods.append('email')
    if form:
        methods.append('form')
    if gdpr:
        methods.append('gdpr')
    if ccpa:
        methods.append('ccpa')
    other = []
    if broker.get('delete_url'):
        other.append('Account deletion page')
    if broker.get('export_url'):
        other.append('Data export page')
    if broker.get('request_subject'):
        other.append('Required subject wording')
    if broker.get('business'):
        other.append('Work-contact seller (opt-in)')
    if broker.get('regional'):
        other.append('Reviewed regional route')
    if category == 'carrier':
        other.append('Carrier opt-in required')
    if category == 'platform':
        other.append('Account platform; excluded from campaigns')
    evidence = extra.get('evidence') or ''
    if not evidence:
        if category == 'regional':
            evidence = broker.get('evidence', '')
        elif category == 'government_registry':
            evidence = next((source['page'] for source in registry.SOURCES if source['key'] == key.split('-', 1)[0]), '')
    return {
        'key': key,
        'name': broker.get('name', key),
        'alias': broker.get('alias', ''),
        'email': broker.get('email', ''),
        'website': broker.get('website', ''),
        'rights_url': rights_url,
        'form_url': form,
        'delete_url': broker.get('delete_url', ''),
        'export_url': broker.get('export_url', ''),
        'source': broker.get('source', ''),
        'category': category,
        'category_label': CATEGORY_LABELS.get(category, category),
        'countries': countries,
        'jurisdictions': jurisdictions,
        'registry_jurisdiction': registry_place(key),
        'email_optout': bool(broker.get('email')),
        'online_form': bool(form),
        'gdpr_request': gdpr,
        'ccpa_request': ccpa,
        'other_mechanisms': other,
        'methods': methods,
        'request_subject': broker.get('request_subject', ''),
        'business': bool(broker.get('business')),
        'platform': category == 'platform',
        'carrier': category == 'carrier',
        'regional': bool(broker.get('regional')),
        'evidence_url': evidence,
        'checked': extra.get('checked', ''),
        'mode': broker.get('mode', ''),
        'region_category': broker.get('category', ''),
        'status': '',
        'request_ref': '',
        'eligible': None,
    }


def _facets() -> dict:
    catalog = engine_adapter.offline_catalog()
    countries, jurisdictions, categories = set(), set(), set()
    for key, broker in catalog.items():
        entry = _entry(key, broker)
        countries.update(entry['countries'])
        jurisdictions.update(entry['jurisdictions'])
        categories.add(entry['category'])
    # Regional entries are reviewed separately and shown when a regional profile is selected.
    try:
        more = json.loads(registry.MORE_LIST.read_text(encoding='utf-8'))
        for key, broker in (more.get('regional') or {}).items():
            if broker.get('mode') != 'manual':
                entry = _entry(key, broker)
                countries.update(entry['countries'])
                jurisdictions.update(entry['jurisdictions'])
                categories.add(entry['category'])
    except (OSError, ValueError):
        pass
    return {
        'countries': sorted(countries),
        'jurisdictions': sorted(jurisdictions),
        'categories': [{'key': key, 'label': CATEGORY_LABELS.get(key, key)} for key in sorted(categories)],
        'methods': [
            {'key': 'email', 'label': 'Email opt-out'},
            {'key': 'form', 'label': 'Online form'},
            {'key': 'gdpr', 'label': 'GDPR request'},
            {'key': 'ccpa', 'label': 'CCPA request'},
        ],
    }


def facets() -> dict:
    return _facets()


def list_brokers(
    *,
    q: str = '',
    country: str = '',
    jurisdiction: str = '',
    category: str = '',
    method: str = '',
    status: str = '',
    eligible_only: bool = False,
    profile: Profile | None = None,
    verified_refs: set[str] | None = None,
    page: int = 1,
    page_size: int = 25,
) -> dict:
    place = profile.jurisdiction if profile else None
    catalog = engine_adapter.catalog_for(place) if place else engine_adapter.offline_catalog()
    overlay = engine_adapter.broker_overlay(profile) if profile else None
    verified = verified_refs or set()
    wanted = str(q or '').strip().lower()
    rows = []
    for key, broker in catalog.items():
        if broker.get('same_as'):
            continue
        entry = _entry(key, broker)
        if wanted and wanted not in entry['name'].lower() and wanted not in entry['alias'].lower() and wanted not in entry['email'].lower():
            continue
        if country and country not in entry['countries'] and 'Global' not in entry['countries']:
            continue
        if jurisdiction and jurisdiction not in entry['jurisdictions'] and 'all' not in entry['jurisdictions']:
            continue
        if category and entry['category'] != category:
            continue
        if method:
            flags = {'email': entry['email_optout'], 'form': entry['online_form'], 'gdpr': entry['gdpr_request'], 'ccpa': entry['ccpa_request']}
            if not flags.get(method, False):
                continue
        if overlay is not None:
            request = overlay['requests'].get(key)
            if request:
                entry['status'] = 'confirmed' if request['ref'] in verified else request['status']
                entry['request_ref'] = request['ref']
            else:
                entry['status'] = 'not_contacted'
            entry['eligible'] = bool(overlay['eligible'].get(key, False))
            if status:
                if status == 'confirmed':
                    if entry['status'] != 'confirmed':
                        continue
                elif entry['status'] != status:
                    continue
            if eligible_only and not entry['eligible']:
                continue
        elif status:
            continue
        rows.append(entry)
    rows.sort(key=lambda row: row['name'].casefold())
    total = len(rows)
    page_size = max(1, min(100, int(page_size or 25)))
    pages = max(1, -(-total // page_size))
    page = max(1, min(int(page or 1), pages))
    return {
        'total': total,
        'page': page,
        'pages': pages,
        'page_size': page_size,
        'items': rows[(page - 1) * page_size: page * page_size],
        'facets': facets(),
        'profile_id': profile.id if profile else None,
        'place': place or '',
    }


def get_broker(key: str, profile: Profile | None = None, verified_refs: set[str] | None = None) -> dict | None:
    catalog = engine_adapter.catalog_for(profile.jurisdiction) if profile else engine_adapter.offline_catalog()
    broker = catalog.get(key)
    if not broker or broker.get('same_as'):
        return None
    entry = _entry(key, broker)
    if profile:
        overlay = engine_adapter.broker_overlay(profile)
        request = overlay['requests'].get(key)
        if request:
            entry['status'] = 'confirmed' if request['ref'] in (verified_refs or set()) else request['status']
            entry['request_ref'] = request['ref']
        else:
            entry['status'] = 'not_contacted'
        entry['eligible'] = bool(overlay['eligible'].get(key, False))
    return entry
