from django.conf import settings
from django.utils.translation import gettext_lazy as _

# ---------------------------------------------------------------------------
# E-mail-only body building blocks.
#
# The `email_template_content` / `email_template_content_html` fields below are
# assembled from these helpers so the plain-text and HTML bodies of an event
# are written once and cannot drift apart, and so every event shares the same
# details card, call-out and spacing. Each helper returns a
# `(plain text, html)` pair. They only produce strings: the Jinja is rendered
# by `Message.render_email_content` / `render_email_content_html`, with the
# context documented in `Message._render_template_string` (`obj`, `config`,
# `email`, `action`, `action_label`, `access_link`).
#
# Neither the shared `template_*` fields nor the shared layout are touched
# here: the layout (header, footer, heading, button, illustration) comes from
# `email_base.html`.
# ---------------------------------------------------------------------------
_FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
_TABLE = 'role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"'
_LINK = "color:#1B6F80; font-weight:700; text-decoration:none;"


def _gate(text, show=""):
    """Plain-text block, with its blank-line separator inside the condition."""
    block = "\n\n" + text
    return "{% if " + show + " %}" + block + "{% endif %}" if show else block


def _wrap(html, show=""):
    return "{% if " + show + " %}" + html + "{% endif %}" if show else html


def _compose(setup, *blocks):
    """Join blocks into `(plain text, html)`, after a Jinja `setup` prelude."""
    text = "".join(plain for plain, _html in blocks).lstrip("\n")
    return setup + text, setup + "".join(html for _plain, html in blocks)


def _para(text, html=None, show="", style=""):
    attrs = ' style="' + style + '"' if style else ""
    return _gate(text, show), _wrap("<p" + attrs + ">" + (html or text) + "</p>", show)


def _heading(text):
    """In-body heading, for events rendered outside `email_heading`."""
    return "", (
        '<h1 class="email-h1" style="margin:0 0 14px 0; font-family:' + _FONT + "; "
        'font-size:26px; line-height:1.28; font-weight:800; letter-spacing:-0.3px; '
        'color:#163A50;">' + text + "</h1>"
    )


def _greeting(name="name"):
    return _para(
        "{% if " + name + " %}Hello {{ " + name + " }},{% else %}Hello,{% endif %}"
    )


def _icon(name):
    """Leading icon cell of a details-card row.

    The image is one of the inline PNGs attached by the e-mail provider
    (`EMAIL_DETAIL_ICONS`, Content-ID `icon-<name>`); the events that use it are
    listed in `DETAIL_ICON_EVENTS`.
    """
    return (
        '<td style="width:30px; padding:9px 0; border-top:1px solid #E7EFF5; '
        'vertical-align:top;"><img src="cid:icon-' + name + '" width="20" '
        'height="20" alt="" style="display:block; width:20px; height:20px; '
        'border:0;"></td>'
    )


def _row(label, value, show="", pre=False, icon="", text=None, vstyle=""):
    """One label/value line of a details card, with an optional leading icon.

    `text` is the plain-text twin of `value` when the HTML carries markup;
    `vstyle` adds inline style to the value cell.
    """
    cell = (
        "padding:9px 0; border-top:1px solid #E7EFF5; font-family:" + _FONT + "; "
        "vertical-align:top; "
    )
    html = (
        "<tr>" + (_icon(icon) if icon else "")
        + '<td class="email-detail-row" style="padding:9px 12px 9px 0; '
        "border-top:1px solid #E7EFF5; font-family:" + _FONT + "; font-size:13px; "
        'line-height:1.5; color:#6B7F8D; width:34%; vertical-align:top;">'
        + label + "</td>"
        '<td class="email-detail-row" style="' + cell + "font-size:14.5px; "
        "line-height:1.5; font-weight:700; color:#163A50;"
        + (" white-space:pre-line;" if pre else "") + vstyle + '">' + value + "</td></tr>"
    )
    plain = value if text is None else text
    return _wrap("\n" + label + ": " + plain, show), _wrap(html, show)


def _card(title, rows, show=""):
    """Light-blue details card; `rows` is a list of `_row` pairs."""
    text = "\n\n" + title + ":" + "".join(plain for plain, _html in rows)
    html = (
        "<table " + _TABLE + ' style="margin:18px 0 0 0; background-color:#F5FAFD; '
        'border:1px solid #DDE9F1; border-radius:14px;">'
        '<tr><td style="padding:16px 20px 6px 20px; font-family:' + _FONT + "; "
        "font-size:11px; line-height:1.4; font-weight:700; letter-spacing:1.1px; "
        'text-transform:uppercase; color:#6B7F8D;">' + title + "</td></tr>"
        '<tr><td style="padding:0 20px 8px 20px;"><table ' + _TABLE + ">"
        + "".join(html for _plain, html in rows)
        + "</table></td></tr></table>"
    )
    return (
        "{% if " + show + " %}" + text + "{% endif %}" if show else text
    ), _wrap(html, show)


def _callout(text, html=None, show=""):
    """Subtle information box for instructions and safety notes."""
    box = (
        "<table " + _TABLE + ' style="margin:18px 0 0 0; background-color:#EFF8FC; '
        'border:1px solid #D6E9F2; border-radius:14px;"><tr>'
        '<td style="padding:14px 18px; font-family:' + _FONT + "; font-size:14px; "
        'line-height:1.65; color:#3A5361;">' + (html or text) + "</td></tr></table>"
    )
    return _gate(text, show), _wrap(box, show)


def _code_box(label, value, show="", size=32):
    """Prominent monospace value (verification code, passphrase)."""
    box = (
        "<table " + _TABLE + ' style="margin:20px 0 0 0; background-color:#F5FAFD; '
        'border:1px solid #DDE9F1; border-radius:14px;"><tr>'
        '<td align="center" style="padding:18px 16px;">'
        '<div style="font-family:' + _FONT + "; font-size:11px; line-height:1.4; "
        "font-weight:700; letter-spacing:1.1px; text-transform:uppercase; "
        'color:#6B7F8D;">' + label + "</div>"
        '<div style="margin-top:8px; font-family:SFMono-Regular, Menlo, Consolas, '
        "'Courier New', monospace; font-size:" + str(size) + "px; line-height:1.3; "
        "font-weight:700; letter-spacing:3px; color:#163A50; word-break:break-all;"
        '">' + value + "</div></td></tr></table>"
    )
    return _gate(label + ": " + value, show), _wrap(box, show)


def _email_body(setup, *blocks):
    """The two e-mail-only body fields of an event, declared once."""
    text, html = _compose(setup, *blocks)
    return {
        "email_template_content": _(text),
        "email_template_content_html": _(html),
    }


# Jinja prelude shared by every event whose `obj` is a `Participant`
# (invitations, update, cancellation, reminders). The recipient is
# `obj.user`; `doctor` is their role, `others` the other active participants
# and `title` the consultation title (the appointment title for a temporary
# consultation, which only carries a generic name).
_PARTICIPANT = (
    "{%- set apt = obj.appointment -%}"
    "{%- set cons = apt.consultation -%}"
    "{%- set name = obj.user.get_full_name() -%}"
    "{%- set doctor = obj.user.is_practitioner -%}"
    '{%- set others = apt.participant_set.all()|selectattr("is_active")'
    '|selectattr("user_id", "ne", obj.user_id)|list -%}'
    "{%- set title = (apt.title if (not cons or cons.temporary) else cons.title)"
    " or (cons.title if cons else none) -%}"
    "{%- set cid = cons.id if (cons and not cons.temporary) else none -%}"
)
# Reminder preludes add the configured lead time and the join window, which the
# reminder wording quotes. Both come from the existing Constance settings.
_PARTICIPANT_REMINDER = (
    _PARTICIPANT
    + "{%- set lead = config.appointment_first_reminder|int(0) -%}"
    "{%- set early = config.appointment_early_join_minutes|int(10) -%}"
)
_DATE = '{{ apt.scheduled_at|localtime|date("l, j F Y") }}'
_CLOCK = (
    '{{ apt.scheduled_at|localtime|time("g:i A") }}'
    '{% if apt.end_expected_at %} – {{ apt.end_expected_at|localtime|time("g:i A") }}{% endif %}'
)
_TZ_TEXT = (
    '{% if apt.scheduled_at|localtime|date("T") %}'
    ' ({{ apt.scheduled_at|localtime|date("T") }}){% endif %}'
)
_TZ_HTML = (
    '{% if apt.scheduled_at|localtime|date("T") %} '
    '<span style="font-weight:700; color:#1B6F80; white-space:nowrap;">'
    '({{ apt.scheduled_at|localtime|date("T") }})</span>{% endif %}'
)
_TIME = _CLOCK + _TZ_TEXT
_TIME_HTML = _CLOCK + _TZ_HTML
_START = '{{ apt.scheduled_at|localtime|time("g:i A") }}' + _TZ_TEXT
_START_HTML = '{{ apt.scheduled_at|localtime|time("g:i A") }}' + _TZ_HTML
# Previous schedule of a rescheduled appointment: only its start is stored.
_PREV_DATE = '{{ apt.previous_scheduled_at|localtime|date("l, j F Y") }}'
_PREV_TIME = (
    '{{ apt.previous_scheduled_at|localtime|time("g:i A") }}'
    '{% if apt.previous_scheduled_at|localtime|date("T") %}'
    ' ({{ apt.previous_scheduled_at|localtime|date("T") }}){% endif %}'
)
_PREV_STYLE = " color:#6B7F8D; text-decoration:line-through;"


def _counterparts():
    """One row per other participant, labelled with *their* role."""
    row = _row(
        "{{ 'Practitioner' if p.user.is_practitioner else 'Patient' }}",
        "{{ p.user.get_full_name() }}",
        "p.user.get_full_name()",
        icon="practitioner",
    )
    more = _row(
        "Also invited",
        "{{ others|length - 3 }} more",
        "others|length > 3",
        icon="practitioner",
    )
    return (
        "{% for p in others[:3] %}" + row[0] + "{% endfor %}" + more[0],
        "{% for p in others[:3] %}" + row[1] + "{% endfor %}" + more[1],
    )


def _appointment_card(title="Appointment details"):
    return _card(
        title,
        [
            _row("Consultation", "{{ title }}", "title", icon="consultation"),
            _row("Consultation ID", "{{ cid }}", "cid", icon="consultation"),
            _counterparts(),
            _row("Date", _DATE, "apt.scheduled_at", icon="calendar"),
            _row(
                "Time", _TIME_HTML, "apt.scheduled_at", icon="clock", text=_TIME
            ),
            _row(
                "Format",
                "{{ 'In person' if apt.type == 'inPerson' else 'Online' }}",
                "apt.type",
                icon="info",
            ),
        ],
        "title or cid or apt.scheduled_at or others",
    )


def _reschedule_card():
    """Previous and new schedule side by side (previous shown only if known)."""
    return _card(
        "Rescheduled appointment",
        [
            _row("Consultation", "{{ title }}", "title", icon="consultation"),
            _row("Consultation ID", "{{ cid }}", "cid", icon="consultation"),
            _counterparts(),
            _row(
                "Previous date", _PREV_DATE, "apt.previous_scheduled_at",
                icon="calendar", vstyle=_PREV_STYLE,
            ),
            _row(
                "Previous time", _PREV_TIME, "apt.previous_scheduled_at",
                icon="clock", vstyle=_PREV_STYLE,
            ),
            _row("New date", _DATE, "apt.scheduled_at", icon="calendar"),
            _row(
                "New time", _TIME_HTML, "apt.scheduled_at", icon="clock", text=_TIME
            ),
            _row(
                "Format",
                "{{ 'In person' if apt.type == 'inPerson' else 'Online' }}",
                "apt.type",
                icon="info",
            ),
        ],
        "title or cid or apt.scheduled_at or others",
    )


# Jinja prelude for `new_message_notification`: `obj` is the chat message. The
# sender's e-mail address is part of `User.name`, so only the real name is used;
# neither the message nor the consultation title (which can name a clinical
# topic) is shown.
_MESSAGE = (
    "{%- set sender = obj.created_by.get_full_name() if obj.created_by else none -%}"
    "{%- set cons = obj.consultation -%}"
    "{%- set cid = cons.id if (cons and not cons.temporary) else none -%}"
)

# Jinja prelude for `consultation_assigned`, whose `obj` is a `Consultation` and
# whose recipient is `obj.beneficiary`.
_CONSULTATION = (
    "{%- set apt = obj.appointments.first() -%}"
    "{%- set name = obj.beneficiary.first_name -%}"
    "{%- set doctor_name = obj.owned_by.get_full_name() if obj.owned_by else none -%}"
    "{%- set patient_name = obj.beneficiary.get_full_name() if obj.beneficiary else none -%}"
    # The creator is named only when it is neither the patient nor the practitioner
    # (those two already have their own labelled rows).
    "{%- set creator_name = obj.created_by.get_full_name() if (obj.created_by_id"
    " and obj.created_by_id != obj.beneficiary_id"
    " and obj.created_by_id != obj.owned_by_id) else none -%}"
    "{%- set early = config.appointment_early_join_minutes|int(10) -%}"
)


# Jinja preludes for events whose `obj` is the recipient themself (`User`), or
# the `Reminder` addressed to them.
_ACCOUNT = "{%- set name = obj.get_full_name() -%}"
_REMINDER = (
    "{%- set name = obj.recipient.get_full_name() -%}"
    "{%- set sender = obj.created_by.get_full_name()"
    " if obj.created_by_id != obj.recipient_id else none -%}"
)
# Passphrase events are rendered by `encryption_admin.tasks` with their own
# context (`user` for the patient, `patient_*` for the practitioner).
_PASSPHRASE_USER = "{%- set name = user.get_full_name() -%}"
_PASSPHRASE_PATIENT = (
    "{%- set patient = (patient_first_name ~ ' ' ~ patient_last_name)|trim -%}"
)
_CONTACT_HTML = (
    "{% if email.support_phone %} on "
    '<a href="tel:{{ email.support_phone_tel }}" style="' + _LINK + 'white-space:nowrap;">'
    "{{ email.support_phone }}</a>{% endif %}"
    "{% if email.support_phone and email.support_email %} or{% endif %}"
    "{% if email.support_email %} at "
    '<a href="mailto:{{ email.support_email }}" style="' + _LINK + '">'
    "{{ email.support_email }}</a>{% endif %}"
)
_CONTACT_TEXT = (
    "{% if email.support_phone %} on {{ email.support_phone }}{% endif %}"
    "{% if email.support_phone and email.support_email %} or{% endif %}"
    "{% if email.support_email %} at {{ email.support_email }}{% endif %}"
)


DEFAULT_NOTIFICATION_MESSAGES = {
    "appointment_first_reminder": {
        "template_subject": _(
            "Your appointment planned {{ obj.appointment.scheduled_at|localtime|date }}"
        ),
        "template_content": _(
            "This is a reminder for your appointment scheduled for {{ obj.appointment.scheduled_at|localtime|date }} at {{ obj.appointment.scheduled_at|localtime|time }}."
        ),
        "template_content_html": _(
            "<p>This is a reminder for your appointment scheduled for <strong>{{ obj.appointment.scheduled_at|localtime|date }}</strong> at <strong>{{ obj.appointment.scheduled_at|localtime|time }}</strong>.</p>"
        ),
        # E-mail-only body. The shared `template_content` and
        # `template_content_html` above stay untouched: they also drive SMS,
        # WhatsApp and in-app notifications.
        "email_subject": _("Your appointment is coming up"),
        "email_heading": _("Your Appointment Is Coming Up"),
        **_email_body(
            _PARTICIPANT_REMINDER,
            _greeting(),
            _para(
                "{% if doctor %}You have a consultation scheduled to start"
                "{% else %}Your consultation is scheduled to start{% endif %}"
                "{% if lead >= 120 and lead % 60 == 0 %} in about "
                "{{ lead // 60 }} hours{% elif lead == 60 %} in about 1 hour"
                "{% elif lead > 0 %} in about {{ lead }} minutes{% endif %}."
            ),
            _appointment_card(),
            _para(
                "The consultation room opens {{ early }} minutes before the "
                "scheduled start.",
                show="early > 0",
                style="margin-top:18px;",
            ),
        ),
        "model": "consultations.Participant",
        "helper_text": "First reminder about appointment",
    },
    "appointment_last_reminder": {
        "template_subject": _(
            "Your appointment will start in {{config.appointment_last_reminder}} minutes"
        ),
        "template_content": _(
            """Your consultation appointment will start at {{ obj.appointment.scheduled_at|localtime|time }}"""
        ),
        "template_content_html": _(
            """<p>Your consultation appointment will start at <strong>{{ obj.appointment.scheduled_at|localtime|time }}</strong></p>"""
        ),
        "action": "join",
        "action_label": _("Join the consultation"),
        "model": "consultations.Participant",
        "helper_text": "Last reminder when it's time to join appointment",
        # E-mail-only (see `appointment_first_reminder`).
        "email_subject": _("Your consultation starts soon"),
        "email_heading": _("Your Consultation Starts Soon"),
        "email_action_label": _("Join Consultation"),
        **_email_body(
            _PARTICIPANT_REMINDER,
            _greeting(),
            _para(
                "{% if apt.scheduled_at %}Your consultation starts at " + _START
                + "{% if config.appointment_last_reminder %}, in about "
                "{{ config.appointment_last_reminder }} minutes{% endif %}."
                "{% else %}Your consultation will start soon.{% endif %}",
                "{% if apt.scheduled_at %}Your consultation starts at <strong>"
                + _START_HTML + "</strong>"
                "{% if config.appointment_last_reminder %}, in about "
                "{{ config.appointment_last_reminder }} minutes{% endif %}."
                "{% else %}Your consultation will start soon.{% endif %}",
            ),
            _appointment_card(),
            _para(
                "{% if early > 0 %}The consultation room opens {{ early }} "
                "minutes before the scheduled start. You can join from then so "
                "the consultation can begin on time."
                "{% else %}Please join so the consultation can start on time."
                "{% endif %}",
                style="margin-top:18px;",
            ),
        ),
    },
    "invitation_to_appointment": {
        "template_subject": _("Your consultation has been scheduled"),
        "template_content": _(
            """Your consultation has been scheduled for {{ obj.appointment.scheduled_at|localtime|date }} at {{ obj.appointment.scheduled_at|localtime|time }} ({{ obj.appointment.scheduled_at }})"""
        ),
        "template_content_html": _(
            """<p>Your consultation has been successfully scheduled.</p>"""
            """<p>Appointment is scheduled for <strong>{{ obj.appointment.scheduled_at|localtime|date }}</strong> at <strong>{{ obj.appointment.scheduled_at|localtime|time }}</strong> ({{ obj.appointment.scheduled_at }})</p>"""
        ),
        "action": "presence",
        "action_label": _("Confirm your presence"),
        "model": "consultations.Participant",
        "helper_text": "Message sent to participant with invitation to join a consultation at a later time",
        # E-mail-only. Sent to every invited participant except the appointment
        # creator, so either role can receive it; the wording follows the
        # recipient's role and whether they are already marked as confirmed.
        "email_subject": _("Your appointment has been scheduled"),
        "email_heading": _("Your Appointment Has Been Scheduled"),
        "email_action_label": _(
            "{% if obj.is_confirmed %}Open Appointment"
            "{% else %}Confirm Your Presence{% endif %}"
        ),
        **_email_body(
            _PARTICIPANT,
            _greeting(),
            _para(
                "An appointment has been scheduled for you. Please review the "
                "details below."
            ),
            _appointment_card("Appointment details"),
            _para(
                "{% if obj.is_confirmed %}Your attendance is already marked as "
                "confirmed.{% else %}Please confirm that you can attend.{% endif %}",
                style="margin-top:18px;",
            ),
        ),
    },
    "invitation_to_ongoing_appointment": {
        "template_subject": _("A consultation is in progress - you are invited"),
        "template_content": _(
            """You have been invited to join a consultation that is currently in progress. """
            """Join now to take part in the call."""
        ),
        "template_content_html": _(
            """<p>You have been invited to join a consultation that is <strong>currently in progress</strong>.</p>"""
            """<p>Join now to take part in the call.</p>"""
        ),
        "action": "join",
        "action_label": _("Join the consultation"),
        "model": "consultations.Participant",
        "helper_text": "Message sent to a participant invited while the call is already running",
        # E-mail-only. Also sent when the appointment is created inside the
        # early-join window (see `handle_invites`), so it can be "starting soon"
        # as well as "in progress".
        "email_subject": _("A consultation is starting soon"),
        "email_heading": _("A Consultation Is Starting Soon"),
        "email_action_label": _("Join Consultation"),
        **_email_body(
            _PARTICIPANT,
            _greeting(),
            _para(
                "You have been invited to join a consultation that is starting "
                "soon or is already in progress."
            ),
            _appointment_card("Consultation details"),
            _para("Please join as soon as you can.", style="margin-top:18px;"),
        ),
    },
    "appointment_cancelled": {
        "template_subject": _("Your appointment has been cancelled"),
        "template_content": _(
            "Your appointment scheduled for {{ obj.appointment.scheduled_at|localtime|date }} at {{ obj.appointment.scheduled_at|localtime|time }} has been cancelled."
        ),
        "template_content_html": _(
            "<p>Your appointment scheduled for {{ obj.appointment.scheduled_at|localtime|date }} at {{ obj.appointment.scheduled_at|localtime|time }} has been cancelled.</p>"
        ),
        "model": "consultations.Participant",
        "helper_text": "Message sent to participant when appointment is cancelled",
        # E-mail-only. The context carries neither who cancelled nor why, so
        # the wording states the fact only. The event has no action, hence no
        # button.
        "email_heading": _("Your Appointment Has Been Cancelled"),
        **_email_body(
            _PARTICIPANT,
            _greeting(),
            _para(
                "{% if doctor %}An appointment in your schedule{% else %}Your "
                "appointment{% endif %} has been cancelled.",
            ),
            _appointment_card("Cancelled appointment"),
            _callout(
                "If you have any questions or would like to arrange a new "
                "appointment, please contact our support team" + _CONTACT_TEXT + ".",
                "If you have any questions or would like to arrange a new "
                "appointment, please contact our support team" + _CONTACT_HTML + ".",
                "email.support_phone or email.support_email",
            ),
        ),
    },
    "appointment_updated": {
        "template_subject": _("Your appointment has been updated"),
        "template_content": _(
            """Your appointment previously scheduled for {{ obj.appointment.previous_scheduled_at|localtime|date }} """
            """at {{ obj.appointment.previous_scheduled_at|localtime|time }} is now scheduled for """
            """{{ obj.appointment.scheduled_at|localtime|date }} at {{ obj.appointment.scheduled_at|localtime|time }}\n"""
        ),
        "template_content_html": _(
            """<p>Your appointment previously scheduled for <strong>{{ obj.appointment.previous_scheduled_at|localtime|date }}</strong> """
            """at <strong>{{ obj.appointment.previous_scheduled_at|localtime|time }}</strong> is now scheduled for """
            """<strong>{{ obj.appointment.scheduled_at|localtime|date }}</strong> at <strong>{{ obj.appointment.scheduled_at|localtime|time }}</strong></p>"""
        ),
        "action": "presence",
        "action_label": _("Confirm your presence"),
        "model": "consultations.Participant",
        "helper_text": "Message sent to participant when appointment date and time is updated",
        # E-mail-only. The card shows the previous and the new schedule; the
        # previous rows only when it is still known (`previous_scheduled_at` is
        # cleared by the next save of the appointment, and only its start is
        # stored, so no previous end time is shown).
        "email_subject": _("Your appointment has been rescheduled"),
        "email_heading": _("Your Appointment Has Been Rescheduled"),
        "email_action_label": _(
            "{% if obj.is_confirmed %}Open Appointment"
            "{% else %}Confirm Your Presence{% endif %}"
        ),
        **_email_body(
            _PARTICIPANT,
            _greeting(),
            _para(
                "The date or time of your appointment has changed. The previous "
                "and the new schedule are shown below."
            ),
            _reschedule_card(),
            _para(
                "Please confirm that the new time works for you.",
                show="not obj.is_confirmed",
                style="margin-top:18px;",
            ),
        ),
    },
    "your_authentication_code": {
        "template_subject": _("Your confirmation code"),
        "template_content": _(
            "To continue your login process, please use your the confirmation code: {{ obj.verification_code }}"
        ),
        "template_content_html": _(
            "<p>To continue your login process, please use your the confirmation code: <strong>{{ obj.verification_code }}</strong></p>"
        ),
        "model": "users.User",
        "helper_text": "Message sent to participant containing their authentication code",
        # E-mail-only. No expiry is stated: the project defines none for the code.
        "email_subject": _("Your verification code"),
        "email_heading": _("Your Verification Code"),
        **_email_body(
            _ACCOUNT,
            _greeting(),
            _para("Use the verification code below to continue signing in to your account."),
            _code_box(
                "Your verification code",
                "{{ obj.verification_code }}",
                "obj.verification_code",
            ),
            _callout(
                "Do not share this code with anyone. If you did not try to sign "
                "in, you can ignore this email."
            ),
        ),
    },
    "new_message_notification": {
        "template_subject": _("New message in consultation"),
        # Opens on static text: a WhatsApp template body may not start with a
        # variable, and Meta validates every language separately.
        "template_content": _(
            "New message from {{ obj.created_by.name }} "
            'in consultation "{{ obj.consultation.title }}": '
            "{{ obj.content }}"
        ),
        "template_content_html": _(
            "<p>New message from {{ obj.created_by.name }} "
            'in consultation "{{ obj.consultation.title }}":</p>'
            "<p>{{ obj.content }}</p>"
        ),
        "action": "message",
        "model": "consultations.Message",
        "helper_text": "Notification sent when a new message is posted in a consultation",
        "action_label": _("Click here to answer"),
        # E-mail-only. The shared body above carries the message itself for
        # SMS, WhatsApp and in-app notifications; the e-mail deliberately does
        # not, as messages can hold health information. `obj` is the chat
        # message, so the recipient is not part of the context: generic greeting.
        "email_subject": _("You have a new message"),
        "email_heading": _("You Have a New Message"),
        "email_action_label": _("View Message"),
        **_email_body(
            _MESSAGE,
            _para("Hello,"),
            _para(
                "{% if sender %}{{ sender }} has sent you a new message"
                "{% else %}You have received a new message{% endif %}."
            ),
            _callout(
                "For your privacy, the content of the message is not included "
                "in this email. Use the button below to read it in your account."
            ),
            _para(
                "Consultation ID: {{ cid }}",
                show="cid",
                style="margin-top:18px; font-size:13.5px; color:#6B7F8D;",
            ),
        ),
    },
    "email_verification": {
        "template_subject": _("Verify your email address"),
        "template_content": _("We are requiring to verify your email address."),
        "template_content_html": _(
            "<p>We are requiring to verify your email address.</p>"
        ),
        "model": "users.User",
        "helper_text": "Message sent to user to verify their email address after registration",
        "action": "verify-email",
        "action_label": _("Verify my email"),
        # E-mail-only. No expiry is stated: the project defines none.
        "email_heading": _("Verify Your Email Address"),
        "email_action_label": _("Verify Email Address"),
        **_email_body(
            _ACCOUNT,
            _greeting(),
            _para(
                "Please verify your email address to confirm that it belongs to "
                "you. Use the button below to complete the verification."
            ),
            _callout(
                "If you did not create an account, you can safely ignore this email."
            ),
        ),
    },
    "reset_password": {
        "template_subject": _("Reset your password"),
        "template_content": _(
            "You requested a password change, ignore this message if it was not requested by you."
        ),
        "template_content_html": _(
            "<p>You requested a password change, ignore this message if it was not requested by you.</p>"
        ),
        "model": "consultations.Message",
        "helper_text": "Notification sent user request to change password",
        "action": "reset",
        "action_label": _("Reset your password"),
        # E-mail-only. No expiry is stated: the project sets none.
        "email_heading": _("Reset Your Password"),
        "email_action_label": _("Reset Password"),
        **_email_body(
            _ACCOUNT,
            _greeting(),
            _para(
                "We received a request to reset the password for your account. "
                "Use the button below to choose a new password."
            ),
            _callout(
                "If you did not request a password reset, you can ignore this "
                "email. Your password will not be changed."
            ),
        ),
    },
    "consultation_assigned": {
        "template_subject": _("A consultation has been assigned to you"),
        "template_content": _(
            'A consultation "{{ obj.title }}" has been assigned to you. You can now interact with it and view its details.'
        ),
        "template_content_html": _(
            '<p>A consultation <strong>"{{ obj.title }}"</strong> has been assigned to you.</p>'
            "<p>You can now interact with it and view its details.</p>"
        ),
        "action": "consultation",
        "action_label": _("View consultation"),
        "model": "consultations.Consultation",
        "helper_text": "Notification sent to patient when a consultation is assigned to them",
        # E-mail-only. The recipient is always the consultation's beneficiary
        # (see `notify_beneficiary_assigned`), so the confirmation wording is
        # patient-facing. `full_html` renders `email_consultation_assigned.html`
        # (shared header and footer included once) instead of the generic
        # `{{ content }}` slot; its HTML body is therefore not declared here,
        # only the plain-text alternative.
        "full_html": True,
        # Patient-friendly wording that does not claim a booking: the subject and
        # heading are the same with or without an appointment. The body and the
        # pill in the HTML file still follow the data (booked and confirmed only
        # when an appointment is scheduled).
        "email_subject": _("A consultation is available for you"),
        "email_heading": _("A Consultation Is Available for You"),
        "email_action_label": _("View Consultation"),
        "email_template_content": _(
            _compose(
                _CONSULTATION,
                _greeting("name"),
                _para(
                    "Your consultation has been booked and confirmed. "
                    "Please find the details below.",
                    show="apt and apt.scheduled_at",
                ),
                _para(
                    "A consultation is now available for you. You can view it in "
                    "your account.",
                    show="not (apt and apt.scheduled_at)",
                ),
                _card(
                    "Consultation details",
                    [
                        _row("Patient", "{{ patient_name }}", "patient_name"),
                        _row("Practitioner", "{{ doctor_name }}", "doctor_name"),
                        _row("Consultation", "{{ obj.title or 'Consultation' }}"),
                        _row("Consultation ID", "{{ obj.id }}"),
                        _row("Created by", "{{ creator_name }}", "creator_name"),
                        _row("Date", _DATE, "apt.scheduled_at"),
                        _row("Time", _TIME, "apt.scheduled_at"),
                    ],
                ),
                _para(
                    "Before you join: {% if early > 0 %}please join {{ early }} "
                    "minutes before the scheduled time so we can check your "
                    "connection and start on time.{% else %}please join at the "
                    "scheduled time so we can start on time.{% endif %}",
                    show="apt and apt.scheduled_at",
                ),
                _para(
                    "If you need to reschedule or have any questions, contact our "
                    "support team" + _CONTACT_TEXT + ".",
                    show="(apt and apt.scheduled_at) and "
                    "(email.support_phone or email.support_email)",
                ),
                _para(
                    "Payment summary (illustrative, not an actual charge): the "
                    "consultation fee, applicable GST / taxes and total amount are "
                    "placeholders. No amount has been charged, no payment has been "
                    "recorded and no receipt exists for this consultation."
                ),
                _para(
                    "Best regards,\nThe {{ config.site_name or 'WaruWenJo' }} Team"
                ),
            )[0]
        ),
    },
    "encryption_passphrase": {
        "template_subject": _("Your encryption passphrase"),
        "template_content": _(
            "End-to-end encryption has been enabled for your account.\n"
            "Your personal passphrase is: {{ passphrase }}\n\n"
            "Keep it safe — you will need it the next time you log in to "
            "decrypt your messages. Nobody at WaruWenJo can recover this passphrase "
            "for you if you lose it."
        ),
        # The HTML body is declared as the shared field because this event is sent
        # as an `EphemeralMessage` without a `template_system_name`: the
        # e-mail-only fields (heading, button, ...) are never read for it, so the
        # heading lives in the body. Only e-mail reads this field here; the
        # shared `template_content` above (SMS, WhatsApp, push) is untouched.
        "template_content_html": _(
            _compose(
                _PASSPHRASE_USER,
                _heading("Your Encryption Passphrase"),
                _greeting(),
                _para(
                    "End-to-end encryption has been enabled for your account. "
                    "Your personal passphrase is shown below."
                ),
                _code_box("Your passphrase", "{{ passphrase }}", size=22),
                _callout(
                    "Keep it safe — you will need it the next time you log in to "
                    "decrypt your messages. Nobody at WaruWenJo can recover this "
                    "passphrase for you if you lose it. Do not share it with anyone."
                ),
            )[1]
        ),
        "model": "users.User",
        "helper_text": "Sent once to a user when their encryption keypair is provisioned",
    },
    "encryption_passphrase_for_practitioner": {
        "template_subject": _(
            "Encryption passphrase for {{ patient_first_name }} {{ patient_last_name }}"
        ),
        "template_content": _(
            "An encryption passphrase has been generated for a patient you "
            "created who has no direct contact method (manual contact).\n\n"
            "Patient: {{ patient_first_name }} {{ patient_last_name }} "
            "(id #{{ patient_id }}, {{ patient_email|default('no email') }})\n"
            "Passphrase: {{ passphrase }}\n\n"
            "Pass it to the patient through your usual secure channel. "
            "It is required for them to read their encrypted messages."
        ),
        # See `encryption_passphrase`: HTML body only. The context carries the
        # patient but not the practitioner receiving it, hence the plain greeting.
        "template_content_html": _(
            _compose(
                _PASSPHRASE_PATIENT,
                _heading("Encryption Passphrase for Your Patient"),
                _para("Hello,"),
                _para(
                    "An encryption passphrase has been generated for a patient you "
                    "registered who cannot be contacted directly. It has been sent "
                    "to you so that you can give it to them."
                ),
                _card(
                    "Patient",
                    [
                        _row("Name", "{{ patient or 'Not provided' }}"),
                        _row("Patient ID", "#{{ patient_id }}"),
                    ],
                ),
                _code_box("Passphrase", "{{ passphrase }}", size=22),
                _callout(
                    "Please give it to the patient through your usual secure "
                    "channel. They need it to read their encrypted messages. Do "
                    "not share it with anyone else."
                ),
            )[1]
        ),
        "model": "users.User",
        "helper_text": "Sent to the practitioner who created a manual-contact patient, carrying the patient's encryption passphrase",
    },
    "reminder": {
        "template_subject": _("Reminder: {{ obj.title }}"),
        "template_content": _(
            "This is an automatic message to remind you: "
            "{% if obj.description %}{{ obj.description }}{% else %}{{ obj.title }}{% endif %}"
        ),
        "template_content_html": _(
            "<p>This is an automatic message to remind you:</p>"
            "{% if obj.description %}<p>{{ obj.description }}</p>"
            "{% else %}<p><strong>{{ obj.title }}</strong></p>{% endif %}"
        ),
        "model": "consultations.Reminder",
        "helper_text": "Custom reminder scheduled by a practitioner towards a contact",
        # E-mail-only. `reminder` has no action, so there is no button. The
        # title and description are the text the sender wrote for this recipient.
        "email_heading": _("Reminder"),
        **_email_body(
            _REMINDER,
            _greeting(),
            _para(
                "{% if sender %}{{ sender }} has set a reminder for you."
                "{% else %}Here is a reminder for you.{% endif %}"
            ),
            _card(
                "Reminder details",
                [
                    _row("Title", "{{ obj.title }}", icon="info"),
                    _row(
                        "Details",
                        "{{ obj.description }}",
                        "obj.description",
                        pre=True,
                        icon="consultation",
                    ),
                    _row(
                        "Consultation",
                        "{{ obj.consultation.title }}",
                        "obj.consultation and obj.consultation.title",
                        icon="consultation",
                    ),
                    _row(
                        "Consultation ID",
                        "{{ obj.consultation.id }}",
                        "obj.consultation and not obj.consultation.temporary",
                        icon="consultation",
                    ),
                ],
            ),
        ),
    },
}


NOTIFICATION_CHOICES = [
    (key, v["helper_text"]) for key, v in DEFAULT_NOTIFICATION_MESSAGES.items()
]
