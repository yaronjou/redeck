using System.Formats.Asn1;
using System.Net;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;

namespace Redeck;

/// <summary>A private certificate authority for this computer, and a certificate for its current addresses. The phone trusts the
/// authority once. It is limited to .local names and private addresses, so it can never vouch for a public website.</summary>
public sealed class Certificates
{
    public X509Certificate2 Authority { get; }
    public X509Certificate2 Server { get; private set; }
    private readonly Store store; private string names = "";

    public Certificates(Store store, IEnumerable<string> names)
    {
        this.store = store;
        var saved = store.ReadSecret("authority");
        if (saved is null) { using var made = MakeAuthority(); store.WriteSecret("authority", saved = made.Export(X509ContentType.Pkcs12)); }
        Authority = X509CertificateLoader.LoadPkcs12(saved, null, X509KeyStorageFlags.Exportable);
        Server = null!; Update(names);
    }

    /// <summary>Makes a new certificate when the computer's addresses changed.</summary>
    public void Update(IEnumerable<string> wanted)
    {
        var list = wanted.Append("localhost").Append("127.0.0.1").Distinct().Order().ToArray(); var key = string.Join(',', list);
        if (key == names && Server.NotAfter > DateTime.Now.AddDays(30)) return;
        using var k = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var r = new CertificateRequest("CN=Redeck", k, HashAlgorithmName.SHA256); var san = new SubjectAlternativeNameBuilder();
        foreach (var n in list) if (IPAddress.TryParse(n, out var ip)) san.AddIpAddress(ip); else san.AddDnsName(n);
        // iPhones want all of these, and at most 825 days.
        r.CertificateExtensions.Add(san.Build()); r.CertificateExtensions.Add(new X509BasicConstraintsExtension(false, false, 0, true));
        r.CertificateExtensions.Add(new X509KeyUsageExtension(X509KeyUsageFlags.DigitalSignature, true));
        r.CertificateExtensions.Add(new X509EnhancedKeyUsageExtension([new("1.3.6.1.5.5.7.3.1")], false));
        r.CertificateExtensions.Add(X509AuthorityKeyIdentifierExtension.CreateFromCertificate(Authority, true, false));
        using var made = r.Create(Authority, DateTimeOffset.UtcNow.AddDays(-1), DateTimeOffset.UtcNow.AddDays(800), RandomNumberGenerator.GetBytes(16)); using var both = made.CopyWithPrivateKey(k);
        // Windows' TLS does not take a key that lives only in memory, so it goes through PKCS#12 once.
        Server = X509CertificateLoader.LoadPkcs12(both.Export(X509ContentType.Pkcs12), null, X509KeyStorageFlags.Exportable); names = key;
    }

    private static X509Certificate2 MakeAuthority()
    {
        using var k = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var r = new CertificateRequest("CN=Redeck on this computer", k, HashAlgorithmName.SHA256);
        r.CertificateExtensions.Add(new X509BasicConstraintsExtension(true, true, 0, true)); r.CertificateExtensions.Add(new X509KeyUsageExtension(X509KeyUsageFlags.KeyCertSign | X509KeyUsageFlags.CrlSign, true));
        r.CertificateExtensions.Add(new X509SubjectKeyIdentifierExtension(r.PublicKey, false)); r.CertificateExtensions.Add(new X509Extension("2.5.29.30", HomeOnly(), true));
        return r.CreateSelfSigned(DateTimeOffset.UtcNow.AddDays(-1), DateTimeOffset.UtcNow.AddYears(10));
    }

    /// <summary>NameConstraints, permitted: DNS local and localhost, and the private IPv4 ranges.</summary>
    private static byte[] HomeOnly()
    {
        var w = new AsnWriter(AsnEncodingRules.DER);
        using (w.PushSequence()) using (w.PushSequence(new Asn1Tag(TagClass.ContextSpecific, 0)))
        {
            foreach (var d in new[] { "local", "localhost" }) using (w.PushSequence()) w.WriteCharacterString(UniversalTagNumber.IA5String, d, new Asn1Tag(TagClass.ContextSpecific, 2));
            foreach (var (net, mask) in new[] { ("10.0.0.0", "255.0.0.0"), ("172.16.0.0", "255.240.0.0"), ("192.168.0.0", "255.255.0.0"), ("169.254.0.0", "255.255.0.0"), ("127.0.0.0", "255.0.0.0") })
                using (w.PushSequence()) w.WriteOctetString([.. IPAddress.Parse(net).GetAddressBytes(), .. IPAddress.Parse(mask).GetAddressBytes()], new Asn1Tag(TagClass.ContextSpecific, 7));
        }
        return w.Encode();
    }

    /// <summary>The authority as a configuration profile, which iPhones install more reliably than a bare certificate.</summary>
    public byte[] AppleProfile()
    {
        var der = Authority.RawData; var h = Convert.ToHexString(SHA256.HashData(der));
        string Uuid(int n) { var s = h.Substring(n * 32, 32); return $"{s[..8]}-{s[8..12]}-{s[12..16]}-{s[16..20]}-{s[20..32]}"; }
        var own = "local.redeck.ca." + h[..12].ToLowerInvariant();   // an iPhone replaces a profile by one with the same identifier: another computer's must stay
        static string Head(string type, string id, string uuid, string name) => $"<key>PayloadType</key><string>{type}</string><key>PayloadVersion</key><integer>1</integer><key>PayloadIdentifier</key><string>{id}</string><key>PayloadUUID</key><string>{uuid}</string><key>PayloadDisplayName</key><string>{name}</string>";
        return Encoding.UTF8.GetBytes("<?xml version=\"1.0\" encoding=\"UTF-8\"?><!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\"><plist version=\"1.0\"><dict>"
            + Head("Configuration", own, Uuid(1), "Redeck (Windows)") + "<key>PayloadDescription</key><string>Lets this phone open Redeck on your computer over an encrypted connection.</string><key>PayloadContent</key><array><dict>"
            + Head("com.apple.security.root", own + ".cert", Uuid(0), "Redeck certificate") + $"<key>PayloadCertificateFileName</key><string>redeck.cer</string><key>PayloadContent</key><data>{Convert.ToBase64String(der)}</data></dict></array></dict></plist>");
    }
}
