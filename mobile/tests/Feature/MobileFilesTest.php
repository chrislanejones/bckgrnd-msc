<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Http\Controllers\MobileFileController;
use Illuminate\Support\Str;
use Native\Mobile\Testing\FakeBridge;
use Tests\TestCase;

/**
 * The phone app's project store and its files in and out (Mobile Night 2). The
 * native halves (picker, share sheet, Save dialog) need a device; these pin the PHP
 * halves and their limits. Each test gets its own storage directory.
 */
final class MobileFilesTest extends TestCase
{
    private string $storage;

    protected function setUp(): void
    {
        parent::setUp();
        $this->storage = sys_get_temp_dir().'/bckgrnd-mobile-test-'.Str::random(8);
        foreach (['app', 'framework/views', 'logs'] as $dir) {
            mkdir($this->storage.'/'.$dir, 0700, true);
        }
        $this->app->useStoragePath($this->storage);
    }

    public function test_the_page_is_marked_as_the_phone_app_and_loads_the_stand_ins(): void
    {
        $this->get('/')->assertOk()
            ->assertSee('<meta name="bckgrnd-shell" content="mobile">', false)
            ->assertSee('/mobile-shell.js?v=', false)
            ->assertSee('viewport-fit=cover', false);
    }

    public function test_the_project_store_lists_writes_and_refuses_a_stale_revision(): void
    {
        $this->postJson('/api/mobile/projects/list')->assertOk()->assertExactJson(['records' => [], 'unreadable' => []]);
        $this->postJson('/api/mobile/projects/write', ['snapshot' => ['id' => 'x'], 'expectedRevision' => 0])
            ->assertStatus(422);
        $this->postJson('/api/mobile/projects/nope')->assertNotFound();
        $this->postJson('/api/mobile/projects/list', [], ['Origin' => 'https://elsewhere.example'])->assertForbidden();
    }

    public function test_an_export_is_uploaded_in_order_and_named_safely(): void
    {
        $id = (string) Str::uuid();
        $this->call('POST', "/api/mobile/files/outbox/{$id}?offset=0", [], [], [], ['CONTENT_TYPE' => 'application/octet-stream'], 'RIFF')->assertOk();
        // Out of order: the next chunk must start where the file ends.
        $this->call('POST', "/api/mobile/files/outbox/{$id}?offset=9", [], [], [], [], 'xx')->assertStatus(409);
        $this->call('POST', "/api/mobile/files/outbox/{$id}?offset=4", [], [], [], [], 'WAVE')->assertOk()->assertJson(['size' => 8]);
        $this->postJson("/api/mobile/files/outbox/{$id}/finish", ['name' => '../../.env', 'size' => 7])->assertStatus(409);
        $this->postJson("/api/mobile/files/outbox/{$id}/finish", ['name' => '../../.env', 'size' => 8])->assertOk()->assertJson(['name' => 'env']);
        $this->assertSame('RIFFWAVE', file_get_contents($this->storage."/app/outbox/{$id}/env"));
        $bridge = FakeBridge::enable();
        try {
            $this->postJson("/api/mobile/files/outbox/{$id}/share")->assertOk();
            $bridge->assertCalled('Share.File', fn (array $p) => $p['filePath'] === storage_path("app/outbox/{$id}/env"));
            $this->postJson("/api/mobile/files/outbox/{$id}/save")->assertOk();
            $bridge->assertCalled('DocumentPicker.Save', fn (array $p) => $p['suggested_name'] === 'env' && $p['mime_type'] === 'application/octet-stream');
            $this->postJson('/api/mobile/files/outbox/not-a-uuid/share')->assertNotFound();
        } finally {
            FakeBridge::disable();
        }
    }

    public function test_a_zip_of_stems_is_saved_as_a_zip(): void
    {
        $id = (string) Str::uuid();
        $this->call('POST', "/api/mobile/files/outbox/{$id}?offset=0", [], [], [], ['CONTENT_TYPE' => 'application/octet-stream'], "PK\x03\x04")->assertOk();
        $this->postJson("/api/mobile/files/outbox/{$id}/finish", ['name' => 'Night drive-r3-stems.zip', 'size' => 4])->assertOk();
        $bridge = FakeBridge::enable();
        try {
            $this->postJson("/api/mobile/files/outbox/{$id}/save")->assertOk();
            $bridge->assertCalled('DocumentPicker.Save', fn (array $p) => $p['suggested_name'] === 'Night drive-r3-stems.zip' && $p['mime_type'] === 'application/zip');
        } finally {
            FakeBridge::disable();
        }
    }

    /** Night 28: a set of stems is hundreds of MB on a phone that may be nearly full. */
    public function test_an_unfinished_upload_is_taken_away_and_room_is_asked_for_first(): void
    {
        [$a, $b] = [(string) Str::uuid(), (string) Str::uuid()];
        $send = fn (string $id, string $bytes) => $this->call('POST', "/api/mobile/files/outbox/{$id}?offset=0", [], [], [], ['CONTENT_TYPE' => 'application/octet-stream'], $bytes);
        $send($a, 'RIFF')->assertOk();
        $this->postJson("/api/mobile/files/outbox/{$a}/discard")->assertOk();
        $this->assertDirectoryDoesNotExist($this->storage."/app/outbox/{$a}");
        // One the page never took away goes when the next starts; a finished one stays.
        $send($a, 'RIFF')->assertOk();
        $send($b, 'RIFF')->assertOk();
        $this->assertDirectoryDoesNotExist($this->storage."/app/outbox/{$a}");
        $this->postJson("/api/mobile/files/outbox/{$b}/finish", ['name' => 'a.wav', 'size' => 4])->assertOk();
        $send($a, 'RIFF')->assertOk();
        $this->assertFileExists($this->storage."/app/outbox/{$b}/a.wav");
        $this->postJson('/api/mobile/files/outbox/not-a-uuid/discard')->assertNotFound();

        $this->postJson('/api/mobile/files/room', ['bytes' => 1])->assertOk();
        $this->postJson('/api/mobile/files/room', ['bytes' => 1 << 60])->assertStatus(507);
    }

    public function test_only_the_pickers_copy_can_be_read_back(): void
    {
        $dir = sys_get_temp_dir().'/bckgrnd-picked-'.Str::random(6).'/cache/picked-documents';
        mkdir($dir, 0700, true);
        file_put_contents($dir.'/take.json', '{"version":2}');

        $this->getJson('/api/mobile/files/picked?path='.urlencode($dir.'/take.json'))
            ->assertOk()->assertExactJson(['name' => 'take.json', 'text' => '{"version":2}']);
        $this->assertFileDoesNotExist($dir.'/take.json', 'The copy is removed once read.');

        $this->getJson('/api/mobile/files/picked?path='.urlencode(base_path('composer.json')))->assertNotFound();
        $this->getJson('/api/mobile/files/picked?path='.urlencode($dir.'/../picked-documents/../../x'))->assertNotFound();
        $this->assertFalse(MobileFileController::isPickedCopy(storage_path('app/cache/picked-documents/x.json')));
        $this->assertTrue(MobileFileController::isPickedCopy('/private/var/mobile/tmp/com.example-Inbox/a.json'));
    }

    public function test_the_picker_is_asked_for_any_file_type(): void
    {
        $bridge = FakeBridge::enable();
        try {
            $this->postJson('/api/mobile/files/pick')->assertOk();
            $bridge->assertCalled('DocumentPicker.Pick', fn (array $p) => $p['mime_types'] === ['*/*']);
        } finally {
            FakeBridge::disable();
        }
    }

    public function test_safe_names(): void
    {
        $this->assertSame('Night two-r6.bckgrnd.json', MobileFileController::safeName('Night two-r6.bckgrnd.json'));
        $this->assertSame('bckgrnd-export', MobileFileController::safeName('upload.part'));
        $this->assertSame('bckgrnd-export', MobileFileController::safeName('...'));
        $this->assertSame('b-c.wav', MobileFileController::safeName('a/b"c.wav'));
        $long = MobileFileController::safeName(str_repeat('夜', 60).'-arrangement-r12-stems.zip');
        $this->assertStringEndsWith('.zip', $long);
        $this->assertLessThanOrEqual(120, mb_strwidth($long));
        $this->assertTrue(mb_check_encoding($long, 'UTF-8'));
    }
}
