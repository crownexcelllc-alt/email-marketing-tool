"""Browser regression: campaign details must not depend on builder option APIs.

Run against a local Client server with Python Playwright installed:
    python test/campaign-details.spec.py http://localhost:3101
All API traffic is mocked; no application database or real account is used.
"""

import json
import os
import sys
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import expect, sync_playwright

base_url = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:3101'
workspace_id = '000000000000000000000001'
user = {
    'id': '000000000000000000000002',
    'workspaceId': workspace_id,
    'email': 'test@example.com',
    'roles': ['owner'],
    'isSuperAdmin': True,
    'permissions': ['*'],
    'status': 'active',
}
campaigns = [
    {
        'id': f'{index:024d}',
        'name': name,
        'workspaceId': workspace_id,
        'channel': 'email',
        'status': status,
        'contactIds': ['000000000000000000000010'],
        'senderAccountIds': ['000000000000000000000011'],
        'stats': {'totalRecipients': 1, 'sentRecipients': 1},
    }
    for index, (name, status) in enumerate([
        ('Running campaign', 'running'),
        ('Completed campaign', 'completed'),
        ('Draft campaign', 'draft'),
    ], start=20)
]

with sync_playwright() as p:
    browser = p.chromium.launch(
        headless=True,
        executable_path=os.environ.get('PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH'),
    )
    context = browser.new_context(viewport={'width': 1440, 'height': 1000})
    context.add_cookies([{'name': 'mp_access_token', 'value': 'local-test', 'url': base_url}])
    context.add_init_script(
        'localStorage.setItem("marketing-platform.auth", ' +
        json.dumps(json.dumps({'state': {'token': 'local-test', 'user': user}, 'version': 0})) + ');'
    )
    requests = []
    fail_details = [False]
    fail_options = [True]

    def mock_api(route):
        url = urlparse(route.request.url)
        # Only allow the local frontend through. Never contact the configured real API.
        if url.netloc == urlparse(base_url).netloc:
            route.continue_()
            return
        path = url.path.rstrip('/')
        requests.append((route.request.method, path, parse_qs(url.query)))
        if path.endswith('/auth/me'):
            payload = user
        elif path.endswith('/campaigns'):
            payload = {'items': campaigns, 'pagination': {'page': 1, 'limit': 100, 'total': 3, 'totalPages': 1}}
        elif path.endswith('/recipient-details'):
            if fail_details[0]:
                route.fulfill(status=500, json={'success': False, 'error': {'message': 'Recipient details unavailable.'}})
                return
            campaign_id = path.split('/')[-2]
            payload = {
                'summary': {'sent': 1, 'pending': 0, 'opened': 0, 'clicked': 0, 'notOpened': 1},
                'items': [{'id': 'recipient', 'contactId': 'contact', 'name': campaign_id,
                           'email': f'{campaign_id}@example.com', 'status': 'sent',
                           'sentAt': None, 'openedAt': None, 'clickedAt': None}],
                'pagination': {'page': 1, 'limit': 10, 'total': 1, 'totalPages': 1, 'hasNext': False, 'hasPrevious': False},
            }
        else:
            # Deliberately fail ALL builder APIs, to verify isolation from details.
            if fail_options[0]:
                route.fulfill(status=503, json={'success': False, 'error': {'message': 'Builder API unavailable.'}})
                return
            payload = [] if path.endswith('/sender-accounts') else {
                'items': [], 'categories': [],
                'pagination': {'page': 1, 'limit': 100, 'total': 0, 'totalPages': 1},
            }
        route.fulfill(json={'success': True, 'data': payload})

    context.route('**/*', mock_api)
    page = context.new_page()
    page.goto(base_url + '/dashboard/campaigns')
    page.wait_for_load_state('networkidle')
    expect(page.get_by_text('Running campaign', exact=True)).to_be_visible()
    # Before the fix, the page also requests every builder option here.
    assert all(path.endswith(('/campaigns', '/auth/me')) for _, path, _ in requests), requests

    for campaign in campaigns:
        page.get_by_role('button', name='View details for ' + campaign['name'], exact=True).click()
        dialog = page.get_by_role('dialog')
        expect(dialog).to_be_visible()
        expect(dialog.get_by_role('heading')).to_contain_text(campaign['name'])
        expect(dialog.get_by_text(campaign['id'] + '@example.com', exact=True)).to_be_visible()
        if os.environ.get('CAMPAIGN_DETAILS_SCREENSHOT'):
            page.screenshot(path=os.environ['CAMPAIGN_DETAILS_SCREENSHOT'], full_page=True)
        dialog.get_by_role('button', name='Sent', exact=False).first.click()
        page.wait_for_load_state('networkidle')
        assert any(query.get('filter') == ['sent'] for _, path, query in requests if path.endswith('/recipient-details'))
        dialog.get_by_role('button', name='Close', exact=True).click()
        expect(dialog).not_to_be_visible()

    # Both the dedicated action and keyboard activation open the same panel.
    row = page.get_by_role('button', name='View details for Running campaign', exact=True)
    row.get_by_role('button', name='View details', exact=True).click()
    expect(page.get_by_role('dialog')).to_be_visible()
    page.get_by_role('dialog').get_by_role('button', name='Close', exact=True).click()
    for key in ['Enter', 'Space']:
        row.focus()
        row.press(key)
        expect(page.get_by_role('dialog')).to_be_visible()
        page.get_by_role('dialog').get_by_role('button', name='Close', exact=True).click()

    # A genuine detail failure is shown in the panel and can be retried.
    fail_details[0] = True
    page.get_by_role('button', name='View details for Running campaign', exact=True).click()
    dialog = page.get_by_role('dialog')
    expect(dialog.get_by_role('alert')).to_contain_text('Recipient details unavailable.')
    fail_details[0] = False
    dialog.get_by_role('button', name='Retry', exact=True).click()
    expect(dialog.get_by_text(campaigns[0]['id'] + '@example.com', exact=True)).to_be_visible()
    dialog.get_by_role('button', name='Close', exact=True).click()

    # Opening the builder still works, but its failures stay in the builder.
    page.get_by_role('button', name='Continue Editing', exact=True).click()
    expect(page.get_by_role('heading', name='Campaign Builder', exact=True)).to_be_visible()
    builder_error = page.get_by_role('alert').filter(has_text='Some campaign builder options')
    expect(builder_error).to_contain_text('Builder API unavailable.')
    fail_options[0] = False
    builder_error.get_by_role('button', name='Retry loading options', exact=True).click()
    expect(builder_error).not_to_be_visible()
    page.get_by_role('button', name='Back to Campaigns', exact=True).click()
    page.get_by_role('button', name='View details for Completed campaign', exact=True).click()
    expect(page.get_by_role('dialog').get_by_text(campaigns[1]['id'] + '@example.com', exact=True)).to_be_visible()
    assert not any(method in ('POST', 'PATCH', 'DELETE') for method, _, _ in requests), requests
    browser.close()
    print('PASS: running/completed/draft details, keyboard and action buttons, recipient filters, retries, and builder isolation')
