"""Jurisdiction labels derived from the engine's own place list."""

from __future__ import annotations

from fuck_data_brokers import laws

PLACE_COUNTRIES: dict[str, str] = {
    'california': 'United States',
    'colorado': 'United States',
    'connecticut': 'United States',
    'delaware': 'United States',
    'indiana': 'United States',
    'iowa': 'United States',
    'kentucky': 'United States',
    'maryland': 'United States',
    'minnesota': 'United States',
    'montana': 'United States',
    'nebraska': 'United States',
    'new_hampshire': 'United States',
    'new_jersey': 'United States',
    'oregon': 'United States',
    'rhode_island': 'United States',
    'tennessee': 'United States',
    'texas': 'United States',
    'utah': 'United States',
    'virginia': 'United States',
    'us_other': 'United States',
    'quebec': 'Canada',
    'canada_other': 'Canada',
    'eu': 'European Union',
    'spain': 'Spain',
    'austria': 'Austria',
    'uk': 'United Kingdom',
    'brazil': 'Brazil',
    'australia': 'Australia',
    'new_zealand': 'New Zealand',
    'switzerland': 'Switzerland',
    'mexico': 'Mexico',
    'south_africa': 'South Africa',
    'japan': 'Japan',
    'chile': 'Chile',
    'argentina': 'Argentina',
    'colombia': 'Colombia',
    'ecuador': 'Ecuador',
    'peru': 'Peru',
    'uruguay': 'Uruguay',
    'israel': 'Israel',
    'india': 'India',
    'nepal': 'Nepal',
    'bhutan': 'Bhutan',
    'turkey': 'Türkiye',
    'south_korea': 'South Korea',
    'singapore': 'Singapore',
    'hong_kong': 'Hong Kong',
    'taiwan': 'Taiwan',
    'albania': 'Albania',
    'bosnia_herzegovina': 'Bosnia and Herzegovina',
    'kosovo': 'Kosovo',
    'montenegro': 'Montenegro',
    'north_macedonia': 'North Macedonia',
    'serbia': 'Serbia',
    'ukraine': 'Ukraine',
    'moldova': 'Moldova',
    'costa_rica': 'Costa Rica',
    'el_salvador': 'El Salvador',
    'nicaragua': 'Nicaragua',
    'panama': 'Panama',
    'dominican_republic': 'Dominican Republic',
    'jamaica': 'Jamaica',
    'barbados': 'Barbados',
    'bahamas': 'The Bahamas',
    'belize': 'Belize',
    'guatemala': 'Guatemala',
    'honduras': 'Honduras',
    'trinidad_tobago': 'Trinidad and Tobago',
    'guyana': 'Guyana',
    'suriname': 'Suriname',
    'paraguay': 'Paraguay',
    'philippines': 'Philippines',
    'china': 'China',
    'macao': 'Macao',
}

CATEGORY_LABELS = {
    'government_registry': 'Government registry',
    'reviewed_broker': 'Reviewed broker',
    'platform': 'Account platform',
    'carrier': 'Phone carrier',
    'regional': 'Regional review',
}


def jurisdiction_options() -> list[dict]:
    rows = []
    for key, (label, law) in laws.PLACES.items():
        rows.append({
            'key': key,
            'label': label,
            'law': law,
            'law_name': laws.LAW_NAME.get(law, law),
            'country': PLACE_COUNTRIES.get(key, ''),
            'regional': key in ('china', 'hong_kong', 'macao', 'taiwan'),
        })
    return rows


def source_category(key: str, broker: dict) -> str:
    if broker.get('regional'):
        return 'regional'
    if key.startswith('app-'):
        return 'platform'
    if key.startswith('tel-'):
        return 'carrier'
    if key.startswith('more-'):
        return 'reviewed_broker'
    return 'government_registry'


def registry_place(key: str) -> str:
    prefix = str(key).split('-', 1)[0]
    return {'ca': 'california', 'or': 'oregon', 'tx': 'texas'}.get(prefix, '')


def coverage_places(broker: dict) -> list[str]:
    only = broker.get('only')
    if isinstance(only, list) and only:
        return sorted(str(place) for place in only)
    return ['all']


def countries_of(places: list[str], fallback: str = '') -> list[str]:
    if places == ['all']:
        return [fallback] if fallback else ['Global']
    names = sorted({PLACE_COUNTRIES.get(place, place.replace('_', ' ').title()) for place in places})
    return names or ([fallback] if fallback else ['Unspecified'])
